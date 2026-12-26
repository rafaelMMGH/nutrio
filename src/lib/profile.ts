// Profile rules (specs/profile). Pure and client-safe: the form and the profile route both call these, so no rule is
// written twice. Goal rules stay in weight-goal.ts. Dates are YYYY-MM-DD keys and the caller decides "today".
import { SHORT_MONTHS } from "@/lib/kpis";
import { formatKg, validateGoal, type Direction, type GoalRow } from "@/lib/weight-goal";

export type Measure = "chest_cm" | "waist_cm" | "arm_cm" | "thigh_cm";
export type ValueKey = Measure | "height_cm" | "weight_kg" | "goal_kg";
export type MeasureRecord = { date: string; value: number };

export const MEASURES: Measure[] = ["chest_cm", "waist_cm", "arm_cm", "thigh_cm"];

// `start` is what the first step from an empty field gives (the goal starts at the weight when there is one).
export const LIMITS: Record<ValueKey, { label: string; unit: "cm" | "kg"; min: number; max: number; step: number; start: number }> = {
  height_cm: { label: "Estatura", unit: "cm", min: 120, max: 220, step: 1, start: 165 },
  weight_kg: { label: "Peso actual", unit: "kg", min: 30, max: 150, step: 0.1, start: 70 },
  goal_kg: { label: "Meta de peso", unit: "kg", min: 30, max: 150, step: 0.1, start: 70 },
  chest_cm: { label: "Pecho", unit: "cm", min: 60, max: 160, step: 0.5, start: 95 },
  waist_cm: { label: "Cintura", unit: "cm", min: 50, max: 160, step: 0.5, start: 85 },
  arm_cm: { label: "Brazo", unit: "cm", min: 15, max: 60, step: 0.5, start: 30 },
  thigh_cm: { label: "Muslo", unit: "cm", min: 30, max: 100, step: 0.5, start: 55 }
};

/** The seven values in page order, which is also Medirme's. */
export const VALUES: ValueKey[] = ["height_cm", "weight_kg", "goal_kg", ...MEASURES];

/** Food icons a user can pick (public/food/<key>.png) and their names. */
export const AVATARS = {
  avocado: "Aguacate",
  strawberry: "Fresa",
  carrot: "Zanahoria",
  tangerine: "Mandarina",
  broccoli: "Brócoli",
  egg: "Huevo",
  watermelon: "Sandía"
} as const;

export const NOTES_MAX = 1000;
export const NAME_MAX = 80;

export type ProfileData = {
  name: string;
  email: string;
  avatar: string | null;
  activity_goal_days: number;
  birth_date: string | null;
  notes: string | null;
  height_cm: number | null;
  /** The latest weight and its day. */
  weight: { kg: number; date: string } | null;
  goal: { kg: number; direction: Direction } | null;
  /** The latest month of the goal history, for "heredada de <mes>". */
  goalRow: GoalRow | null;
  /** The last two records of each measurement, newest first. */
  records: Record<Measure, MeasureRecord[]>;
};

/** What the form holds: text as typed, so a half-written number is never lost or rounded. */
export type Draft = Record<"name" | "email" | "birth_date" | "notes" | ValueKey, string> & {
  avatar: string | null;
  activity_goal_days: number;
  direction: Direction | null;
};

/** Only the changed fields; the goal and its direction are one change. NaN is text that is not a number. */
export type Changes = {
  name?: string;
  email?: string;
  avatar?: string | null;
  activity_goal_days?: number;
  birth_date?: string | null;
  notes?: string | null;
  height_cm?: number | null;
  weight_kg?: number;
  goal?: { kg: number; direction: Direction | null } | null;
} & Partial<Record<Measure, number>>;

export type Refusal = { field: keyof Draft; message: string };

export function formatValue(key: ValueKey, value: number) {
  return LIMITS[key].unit === "kg" ? formatKg(value) : String(value);
}

/** A typed number with a comma or a point; null when empty, NaN when it is not a number. */
export function parseNumber(text: string) {
  const value = text.trim().replace(",", ".");
  if (value === "") return null;
  return /^-?\d*\.?\d+$|^-?\d+\.$/.test(value) ? Number(value) : NaN;
}

export function isRealDate(value: string) {
  const day = new Date(`${value}T00:00:00Z`);
  return /^\d{4}-\d{2}-\d{2}$/.test(value) && !Number.isNaN(day.getTime()) && day.toISOString().startsWith(value);
}

/** Full years between two dates. */
export function ageOn(birth: string, today: string) {
  return Number(today.slice(0, 4)) - Number(birth.slice(0, 4)) - (today.slice(5) < birth.slice(5) ? 1 : 0);
}

/** "10 nov", with the year when it is not the current one. */
export function shortDate(date: string, today: string) {
  const [year, month, day] = date.split("-").map(Number);
  return `${day} ${SHORT_MONTHS[month - 1]}${date.slice(0, 4) === today.slice(0, 4) ? "" : ` ${year}`}`;
}

/** One step up or down, on the step grid and inside the limits; an empty value goes to its start. */
export function stepValue(key: ValueKey, current: number | null, direction: 1 | -1, start = LIMITS[key].start) {
  const { min, max, step } = LIMITS[key];
  if (current === null || Number.isNaN(current)) return start;
  const steps = current / step;
  const next = direction > 0 ? Math.floor(steps + 1e-6) + 1 : Math.ceil(steps - 1e-6) - 1;
  return Math.min(max, Math.max(min, Number((next * step).toFixed(1))));
}

/** The nearest step within the limits: where a tape or a ruler let go at `value` comes to rest. */
export function settle(key: ValueKey, value: number) {
  const { min, max, step } = LIMITS[key];
  return Math.min(max, Math.max(min, Number((Math.round(value / step) * step).toFixed(1))));
}

const KEY_STEPS: Record<string, number> = { ArrowRight: 1, ArrowUp: 1, ArrowLeft: -1, ArrowDown: -1, PageUp: 10, PageDown: -10, Home: -Infinity, End: Infinity };

/** Where a pressed key takes a slider showing `shown`, or null for a key that is not the slider's. */
export function keyStep(key: ValueKey, shown: number, pressed: string) {
  const steps = KEY_STEPS[pressed];
  if (steps === undefined) return null;
  const { min, max, step } = LIMITS[key];
  if (!Number.isFinite(steps)) return steps > 0 ? max : min;
  return settle(key, shown + steps * step);
}

/** The measurement Medirme opens on (REQ-21): the first one never saved, or the waist. */
export function firstToMeasure(records: Record<Measure, MeasureRecord[]>): Measure {
  return MEASURES.find((key) => records[key].length === 0) ?? "waist_cm";
}

/** The line under a measurement: what it was while changed, else the change since the record before. */
export function recordLine(key: ValueKey, records: MeasureRecord[], changed: boolean, today: string) {
  const [last, before] = records;
  if (!last) return null;
  const { unit } = LIMITS[key];
  if (changed) return `antes ${formatValue(key, last.value)} ${unit}`;
  if (!before) return `Medido el ${shortDate(last.date, today)}`;
  const difference = Number((last.value - before.value).toFixed(1));
  const since = `desde el ${shortDate(before.date, today)}`;
  return difference === 0 ? `Sin cambio ${since}` : `${difference > 0 ? "+" : "−"}${Math.abs(difference)} ${unit} ${since}`;
}

export function draftOf(saved: ProfileData): Draft {
  const text = (key: ValueKey, value: number | null | undefined) => (value == null ? "" : formatValue(key, value));
  return {
    name: saved.name,
    email: saved.email,
    avatar: saved.avatar,
    activity_goal_days: saved.activity_goal_days,
    birth_date: saved.birth_date ?? "",
    notes: saved.notes ?? "",
    height_cm: text("height_cm", saved.height_cm),
    weight_kg: text("weight_kg", saved.weight?.kg),
    goal_kg: text("goal_kg", saved.goal?.kg),
    direction: saved.goal?.direction ?? null,
    chest_cm: text("chest_cm", saved.records.chest_cm[0]?.value),
    waist_cm: text("waist_cm", saved.records.waist_cm[0]?.value),
    arm_cm: text("arm_cm", saved.records.arm_cm[0]?.value),
    thigh_cm: text("thigh_cm", saved.records.thigh_cm[0]?.value)
  };
}

/** The one definition of "changed": it feeds the counter, the checks, the request and the warning on leaving. */
export function changesOf(saved: ProfileData, draft: Draft): Changes {
  // Compared with what the form shows, so a stored 74.45 (shown as 74.5) is not a change.
  const before = draftOf(saved);
  const changes: Changes = {};
  const differs = (key: ValueKey) => !Object.is(parseNumber(draft[key]), parseNumber(before[key]));

  for (const key of ["name", "email"] as const) if (draft[key].trim() !== before[key]) changes[key] = draft[key].trim();
  for (const key of ["birth_date", "notes"] as const) if (draft[key] !== before[key]) changes[key] = draft[key] || null;
  if (draft.avatar !== before.avatar) changes.avatar = draft.avatar;
  if (draft.activity_goal_days !== before.activity_goal_days) changes.activity_goal_days = draft.activity_goal_days;
  if (differs("height_cm")) changes.height_cm = parseNumber(draft.height_cm);
  // A weight or a measurement cannot be emptied (REQ-7): an empty field is one still being typed.
  for (const key of ["weight_kg", ...MEASURES] as const) {
    const value = parseNumber(draft[key]);
    if (value !== null && differs(key)) changes[key] = value;
  }
  if (differs("goal_kg") || draft.direction !== before.direction) {
    const kg = parseNumber(draft.goal_kg);
    changes.goal = kg === null && draft.direction === null ? null : { kg: kg ?? NaN, direction: draft.direction };
  }
  return changes;
}

const STEP_MESSAGE: Record<string, string> = {
  "1": "Usa centímetros enteros, por ejemplo 174.",
  "0.5": "Usa pasos de 0.5, por ejemplo 92.5.",
  "0.1": "Usa un solo decimal, por ejemplo 70.5."
};

function checkValue(key: ValueKey, value: number) {
  const { min, max, step, unit } = LIMITS[key];
  if (Number.isNaN(value)) return "Escribe un número.";
  if (value < min || value > max) return `Debe estar entre ${min} y ${max} ${unit}.`;
  const steps = value / step;
  return Math.abs(steps - Math.round(steps)) < 1e-6 ? null : STEP_MESSAGE[step];
}

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/** Refusals of the changed fields only, in page order. `weight` is the saved one; the goal is checked against the new one if it changes. */
export function validateProfile(changes: Changes, { weight, today }: { weight: number | null; today: string }): Refusal[] {
  const refusals: Refusal[] = [];
  const refuse = (field: Refusal["field"], message: string | null) => message && refusals.push({ field, message });
  if (changes.name !== undefined && !changes.name.trim()) refuse("name", "Escribe tu nombre.");
  if (changes.email !== undefined && !EMAIL.test(changes.email)) refuse("email", "Escribe un correo válido, por ejemplo nombre@correo.com.");
  if (changes.birth_date != null && !(isRealDate(changes.birth_date) && changes.birth_date <= today && ageOn(changes.birth_date, today) < 120)) {
    refuse("birth_date", "Elige una fecha de nacimiento válida.");
  }
  if (changes.height_cm != null) refuse("height_cm", checkValue("height_cm", changes.height_cm));
  const badWeight = changes.weight_kg === undefined ? null : checkValue("weight_kg", changes.weight_kg);
  refuse("weight_kg", badWeight);
  if (changes.goal) {
    const against = badWeight === null ? (changes.weight_kg ?? weight) : weight;
    for (const item of validateGoal({ direction: changes.goal.direction, goal: changes.goal.kg, weight: against })) {
      refuse(item.field === "goal" ? "goal_kg" : "direction", item.message);
    }
  }
  for (const key of MEASURES) if (changes[key] !== undefined) refuse(key, checkValue(key, changes[key]));
  return refusals;
}
