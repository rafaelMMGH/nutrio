import { id, now } from "@/lib/domain/nutrition";
import type { Prisma } from "@/generated/prisma/client";

type DayFields = { meals_done?: string[]; water_glasses?: number; exercised?: boolean };

/**
 * Saves a day's weight (and any other field of that day sent with it) and records the weight it replaced, for the verified
 * Deshacer restore (metric-dials-peso REQ-11, REQ-14). Run it inside a transaction; the dashboard's dial and the profile share it.
 */
export async function saveDayWeight(tx: Prisma.TransactionClient, userId: string, day: Date, changes: DayFields & { weight_kg: number | null }) {
  // The touch goes first: its row lock serialises overlapping weight saves, so `replaced` is what the previous one stored.
  await tx.dailyLog.updateMany({ where: { user_id: userId, date: day }, data: { updated_at: now() } });
  const where = { user_id_date: { user_id: userId, date: day } };
  const previous = await tx.dailyLog.findUnique({ where });
  const stamp = now();
  const replaced_weight_kg = previous?.weight_kg ?? null;
  const log = await tx.dailyLog.upsert({
    where,
    update: { ...changes, replaced_weight_kg, updated_at: stamp },
    // created_at equals updated_at only on a row this save created: the restore deletes it on that proof.
    create: { id: id(), user_id: userId, date: day, meals_done: [], water_glasses: 0, ...changes, replaced_weight_kg, created_at: stamp, updated_at: stamp }
  });
  return { log, replaced_weight_kg };
}
