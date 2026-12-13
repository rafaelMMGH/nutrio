// Weight-goal rules (metric-dials-goal). Pure and client-safe: the form, the goals route and the settings page all call
// these, so no rule is written twice. Weights are compared in integer tenths, half up, so 74.45 and 74.5 agree everywhere.

export type Direction = "gain" | "lose";
export type GoalRefusal = { field: "direction" | "goal"; message: string };
export type GoalRow = { year: number; month: number; goal_kg: number; direction: Direction };
type WeightLog = { date: string; weight_kg?: number | null };

export const GOAL_MIN = 30;
export const GOAL_MAX = 150;

const MONTHS = ["enero", "febrero", "marzo", "abril", "mayo", "junio", "julio", "agosto", "septiembre", "octubre", "noviembre", "diciembre"];

/** Integer tenths, half up. The toPrecision pass drops float noise (74.45 * 10 is not exactly 744.5). */
export function toTenths(kg: number) {
  return Math.round(Number((kg * 10).toPrecision(12)));
}

export function isTenths(n: number) {
  return Math.abs(n * 10 - Math.round(n * 10)) < 1e-9;
}

/** One decimal with a period, rounded like every comparison: 74.45 -> "74.5", 72 -> "72.0". */
export function formatKg(kg: number) {
  return (toTenths(kg) / 10).toFixed(1);
}

/** Weight of the most recent date that has one; days logged without a weight are skipped. */
export function latestWeight(logs: WeightLog[]) {
  let best: WeightLog | null = null;
  for (const log of logs) {
    if (typeof log.weight_kg !== "number") continue;
    if (best === null || log.date > best.date) best = log;
  }
  return best?.weight_kg ?? null;
}

/** The row of the greatest (year, month); insertion order means nothing. */
export function latestRow<T extends { year: number; month: number }>(rows: T[]): T | null {
  let best: T | null = null;
  for (const row of rows) {
    if (best === null || row.year > best.year || (row.year === best.year && row.month > best.month)) best = row;
  }
  return best;
}

/** Same rule as the migration seed: lose when the goal is below the weight, else gain (no weight: gain). */
export function inferDirection(goal: number, weight: number | null): Direction {
  return weight !== null && goal < toTenths(weight) / 10 ? "lose" : "gain";
}

/** Direction of the active goal: the latest row's while its goal matches, else inferred; none without a goal. */
export function goalDirection(goal: number | null, row: GoalRow | null, weight: number | null): Direction | null {
  if (goal === null) return null;
  return row !== null && row.goal_kg === goal ? row.direction : inferDirection(goal, weight);
}

/** Reached by direction (metric-dials-peso D10), in tenths: at or below the goal to lose, at or above to gain. */
export function goalReached(weight: number | null, goal: number | null, direction: Direction | null) {
  if (weight === null || goal === null || direction === null) return false;
  return direction === "lose" ? toTenths(weight) <= toTenths(goal) : toTenths(weight) >= toTenths(goal);
}

/** Kilos between a weight and the goal, computed in tenths so 71.3 - 70.1 is 1.2. */
export function goalGap(weight: number, goal: number) {
  return Math.abs(toTenths(weight) - toTenths(goal)) / 10;
}

/** Refusals in display order: missing, range, decimals, direction against the latest weight. */
export function validateGoal(input: { direction: Direction | null; goal: number | string | null | undefined; weight: number | null }) {
  const refusals: GoalRefusal[] = [];
  if (input.direction === null) refusals.push({ field: "direction", message: "Elige si quieres aumentar o disminuir de peso." });

  const text = typeof input.goal === "string" ? input.goal.trim() : input.goal;
  const goal = text === "" || text == null ? NaN : Number(text);
  if (Number.isNaN(goal)) {
    refusals.push({ field: "goal", message: "Escribe tu meta en kilogramos." });
    return refusals;
  }
  if (goal < GOAL_MIN || goal > GOAL_MAX) {
    refusals.push({ field: "goal", message: `La meta debe estar entre ${GOAL_MIN} y ${GOAL_MAX} kg.` });
  } else if (!isTenths(goal)) {
    refusals.push({ field: "goal", message: "Usa un solo decimal, por ejemplo 70.5." });
  } else if (input.direction !== null && input.weight !== null) {
    const current = toTenths(input.weight);
    if (input.direction === "lose" && toTenths(goal) >= current) {
      refusals.push({ field: "goal", message: `Para disminuir, tu meta debe ser menor que tu peso actual (${formatKg(input.weight)} kg).` });
    } else if (input.direction === "gain" && toTenths(goal) <= current) {
      refusals.push({ field: "goal", message: `Para aumentar, tu meta debe ser mayor que tu peso actual (${formatKg(input.weight)} kg).` });
    }
  }
  return refusals;
}

/** "heredada de octubre" when the latest row is from an earlier month and still holds the active goal. */
export function inheritedNote(row: GoalRow | null, goal: number | null, now: { year: number; month: number }) {
  if (row === null || goal === null || row.goal_kg !== goal) return null;
  if (row.year * 12 + row.month >= now.year * 12 + now.month) return null;
  const name = MONTHS[row.month - 1];
  return row.year === now.year ? `heredada de ${name}` : `heredada de ${name} de ${row.year}`;
}
