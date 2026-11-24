import { id, now } from "@/lib/domain/nutrition";
import { json } from "@/lib/http/respond";
import { requireSession } from "@/lib/http/auth";
import { prisma } from "@/lib/storage/pg";
import { dailyLogSchema, isoDateSchema } from "@/lib/validation/schemas";
import { ZodError } from "zod";

type Params = { params: Promise<{ date: string }> };

export async function PUT(request: Request, { params }: Params) {
  const auth = await requireSession();
  if (auth.response) return auth.response;
  try {
    const date = isoDateSchema.parse((await params).date);
    const body = dailyLogSchema.parse(await request.json());
    const day = new Date(`${date}T00:00:00.000Z`);
    const where = { user_id_date: { user_id: auth.user.id, date: day } };
    const changes = {
      ...(body.meals_done ? { meals_done: [...new Set(body.meals_done)] } : {}),
      ...(body.water_glasses !== undefined ? { water_glasses: body.water_glasses } : {}),
      ...(body.weight_kg !== undefined ? { weight_kg: body.weight_kg } : {}),
      ...(body.exercised !== undefined ? { exercised: body.exercised } : {})
    };
    const create = { id: id(), user_id: auth.user.id, date: day, meals_done: [], water_glasses: 0 };

    // One row per user and day (unique index): upsert so two first saves of a day can't create two rows.
    if (body.weight_kg === undefined) {
      const stamp = now();
      const log = await prisma.dailyLog.upsert({ where, update: { ...changes, updated_at: stamp }, create: { ...create, ...changes, created_at: stamp, updated_at: stamp } });
      return json({ log: toLog(date, log) });
    }

    // A weight save also records the weight it replaced, for the verified Deshacer restore (REQ-11, REQ-14).
    const saved = await prisma.$transaction(async (tx) => {
      // The touch goes first: its row lock serialises overlapping weight saves, so `replaced` is what the previous one stored.
      await tx.dailyLog.updateMany({ where: { user_id: auth.user.id, date: day }, data: { updated_at: now() } });
      const previous = await tx.dailyLog.findUnique({ where });
      const stamp = now();
      const replaced_weight_kg = previous?.weight_kg ?? null;
      const log = await tx.dailyLog.upsert({
        where,
        update: { ...changes, replaced_weight_kg, updated_at: stamp },
        // created_at equals updated_at only on a row this save created: the restore deletes it on that proof.
        create: { ...create, ...changes, replaced_weight_kg, created_at: stamp, updated_at: stamp }
      });
      return { log, replaced_weight_kg };
    });
    return json({ log: { ...toLog(date, saved.log), replaced_weight_kg: saved.replaced_weight_kg }, replaced_weight_kg: saved.replaced_weight_kg });
  } catch (error) {
    if (error instanceof ZodError) return json({ error: "Invalid request", issues: error.flatten() }, 400);
    // Operation name only: the body holds the user's weight (constitution, privacy).
    console.error("[api/daily-logs]", { op: "save-day-log" }, error);
    return json({ error: "No se pudo guardar" }, 500);
  }
}

function toLog(date: string, log: { meals_done: string[]; water_glasses: number; weight_kg: number | null; exercised: boolean }) {
  return { date, meals_done: log.meals_done, water_glasses: log.water_glasses, weight_kg: log.weight_kg, exercised: log.exercised };
}
