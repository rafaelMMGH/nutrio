import type { Prisma } from "@/generated/prisma/client";
import { id, now } from "@/lib/domain/nutrition";
import { MEASURES, type Changes, type Measure, type MeasureRecord, type ProfileData } from "@/lib/profile";
import { saveDayWeight } from "@/lib/server/day-weight";
import { prisma } from "@/lib/storage/pg";
import { goalDirection, latestRow, type Direction } from "@/lib/weight-goal";

// Reads and writes of the Perfil page (specs/profile). These tables are not AppDb collections: only the page and its route
// use them, and birth date, height, notes and measurements must reach nothing else (REQ-16).

const key = (date: Date) => date.toISOString().slice(0, 10);

/** Everything the page shows, for one user. */
export async function readProfile(userId: string): Promise<ProfileData> {
  const [user, details, weight, goalRows, rows] = await Promise.all([
    prisma.user.findUniqueOrThrow({ where: { id: userId } }),
    prisma.profile.findUnique({ where: { user_id: userId } }),
    readWeight(userId),
    prisma.weightGoalMonth.findMany({ where: { user_id: userId }, orderBy: { seq: "asc" } }),
    prisma.bodyMeasurement.findMany({ where: { user_id: userId }, orderBy: { seq: "asc" } })
  ]);
  const goalRow = latestRow(goalRows.map(({ year, month, goal_kg, direction }) => ({ year, month, goal_kg, direction: direction as Direction })));
  const direction = goalDirection(user.weight_goal_kg, goalRow, weight?.kg ?? null);
  // "Latest" is by date, not by insertion: a day's row can be written after a later one.
  const newest = [...rows].sort((a, b) => b.date.getTime() - a.date.getTime());
  const last = (measure: Measure) => newest.flatMap((row): MeasureRecord[] => (row[measure] === null ? [] : [{ date: key(row.date), value: row[measure] }])).slice(0, 2);
  return {
    name: user.name,
    email: user.email,
    avatar: user.avatar,
    activity_goal_days: user.activity_goal_days,
    birth_date: details?.birth_date ? key(details.birth_date) : null,
    notes: details?.notes ?? null,
    height_cm: details?.height_cm ?? null,
    weight,
    goal: user.weight_goal_kg === null || direction === null ? null : { kg: user.weight_goal_kg, direction },
    goalRow,
    records: { chest_cm: last("chest_cm"), waist_cm: last("waist_cm"), arm_cm: last("arm_cm"), thigh_cm: last("thigh_cm") }
  };
}

/** The weight of the most recent day that has one. */
export async function readWeight(userId: string) {
  const log = await prisma.dailyLog.findFirst({ where: { user_id: userId, weight_kg: { not: null } }, orderBy: { date: "desc" } });
  return log ? { kg: log.weight_kg!, date: key(log.date) } : null;
}

/** Writes validated changes. Run it inside a transaction: they are stored together or not at all (REQ-12). */
export async function writeProfile(tx: Prisma.TransactionClient, userId: string, today: string, changes: Changes) {
  const stamp = now();
  const day = new Date(`${today}T00:00:00.000Z`);
  const { name, email, avatar, activity_goal_days, birth_date, notes, height_cm, weight_kg, goal } = changes;

  // The user goes first, always: its row lock puts overlapping saves in order, so each is stored whole.
  await tx.user.update({
    where: { id: userId },
    data: { name, email, avatar, activity_goal_days, ...(goal !== undefined ? { weight_goal_kg: goal?.kg ?? null } : {}), updated_at: stamp }
  });

  if (birth_date !== undefined || notes !== undefined || height_cm !== undefined) {
    const fields = { birth_date: birth_date ? new Date(`${birth_date}T00:00:00.000Z`) : birth_date, notes, height_cm, updated_at: stamp };
    await tx.profile.upsert({ where: { user_id: userId }, update: fields, create: { user_id: userId, created_at: stamp, ...fields } });
  }

  // A goal also writes the month's history row (metric-dials-goal REQ-2); removing it writes none (REQ-5).
  if (goal?.direction) {
    const [year, month] = today.split("-").map(Number);
    const fields = { goal_kg: goal.kg, direction: goal.direction, updated_at: stamp };
    await tx.weightGoalMonth.upsert({
      where: { user_id_year_month: { user_id: userId, year, month } },
      create: { id: `wgm-${userId}-${today.slice(0, 7)}`, user_id: userId, year, month, created_at: stamp, ...fields },
      update: fields
    });
  }

  if (weight_kg !== undefined) await saveDayWeight(tx, userId, day, { weight_kg });

  const measured = Object.fromEntries(MEASURES.filter((measure) => changes[measure] !== undefined).map((measure) => [measure, changes[measure]]));
  if (Object.keys(measured).length) {
    await tx.bodyMeasurement.upsert({
      where: { user_id_date: { user_id: userId, date: day } },
      update: { ...measured, updated_at: stamp },
      create: { id: id(), user_id: userId, date: day, ...measured, created_at: stamp, updated_at: stamp }
    });
  }
}
