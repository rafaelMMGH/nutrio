import { now } from "@/lib/domain/nutrition";
import { json } from "@/lib/http/respond";
import { requireSession } from "@/lib/http/auth";
import { prisma } from "@/lib/storage/pg";
import { isoDateSchema, weightRestoreSchema } from "@/lib/validation/schemas";
import { ZodError } from "zod";

type Params = { params: Promise<{ date: string }> };

class Conflict extends Error {}

/** Deshacer: puts back the weight the latest save replaced, only if the server's record still says so (metric-dials-peso REQ-14). */
export async function POST(request: Request, { params }: Params) {
  const auth = await requireSession();
  if (auth.response) return auth.response;
  try {
    const date = isoDateSchema.parse((await params).date);
    const body = weightRestoreSchema.parse(await request.json());
    // The toast outlived the day: nothing to restore.
    if (body.today !== date) return json({ error: "Invalid request" }, 400);
    const day = new Date(`${date}T00:00:00.000Z`);

    const log = await prisma.$transaction(async (tx) => {
      const row = await tx.dailyLog.findUnique({ where: { user_id_date: { user_id: auth.user.id, date: day } } });
      if (!row || row.replaced_weight_kg !== body.weight_kg) throw new Conflict();
      const guard = { id: row.id, updated_at: row.updated_at };
      // Hard delete (user-authorized exception to soft delete, D17): only a row this save created (one stamp) and that holds nothing else.
      const created = row.created_at.getTime() === row.updated_at.getTime() && row.meals_done.length === 0 && row.water_glasses === 0 && !row.exercised;
      if (body.weight_kg === null && created) {
        if ((await tx.dailyLog.deleteMany({ where: guard })).count === 0) throw new Conflict();
        return null;
      }
      // A swap: the column keeps holding a value the row held, so a repeated or crafted restore only moves between real values.
      const swapped = await tx.dailyLog.updateMany({ where: guard, data: { weight_kg: body.weight_kg, replaced_weight_kg: row.weight_kg, updated_at: now() } });
      if (swapped.count === 0) throw new Conflict();
      return tx.dailyLog.findUniqueOrThrow({ where: { id: row.id } });
    });
    return json({ log: log && { date, meals_done: log.meals_done, water_glasses: log.water_glasses, weight_kg: log.weight_kg, exercised: log.exercised } });
  } catch (error) {
    if (error instanceof Conflict) return json({ error: "Conflict" }, 409);
    if (error instanceof ZodError) return json({ error: "Invalid request", issues: error.flatten() }, 400);
    console.error("[api/daily-logs]", { op: "restore-weight" }, error);
    return json({ error: "No se pudo deshacer" }, 500);
  }
}
