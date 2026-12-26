// What each of the seven values needs, the same on the page and in Medirme: what it goes back to, its message, its line
// and how to measure it.
import { draftOf, formatValue, LIMITS, parseNumber, recordLine, shortDate, type ValueKey } from "@/lib/profile";
import { inheritedNote } from "@/lib/weight-goal";
import type { FormProps } from "./ProfileView";

export const HELP: Record<ValueKey, string> = {
  height_cm: "Sin zapatos, con la espalda contra la pared.",
  weight_kg: "Al guardar, se registra como tu peso de hoy.",
  goal_kg: "La que acordaste con tu nutriólogo.",
  chest_cm: "Pasa la cinta por la parte más ancha, con los brazos abajo.",
  waist_cm: "Entre la última costilla y la cadera, al soltar el aire.",
  arm_cm: "A media altura entre el hombro y el codo, con el brazo suelto.",
  thigh_cm: "En la parte más ancha, de pie y con el peso repartido."
};

const EMPTY: Partial<Record<ValueKey, string>> = { weight_kg: "Sin registro", goal_kg: "Sin meta" };

/** A number inside the field's limits, or null: what a slider or the list can show. */
export function currentValue(field: ValueKey, text: string) {
  const value = parseNumber(text);
  return value !== null && value >= LIMITS[field].min && value <= LIMITS[field].max ? value : null;
}

export function describeValue(field: ValueKey, text: string) {
  const value = currentValue(field, text);
  return value === null ? (EMPTY[field] ?? "Sin medida") : `${formatValue(field, value)} ${LIMITS[field].unit}`;
}

/** The props of a value's NumberField. Height and goal may stay empty; an emptied weight or measurement goes back to the stored one. */
export function fieldProps(field: ValueKey, { draft, saved, errors, today, set }: FormProps) {
  const stored = draftOf(saved);
  const changed = parseNumber(draft[field]) !== parseNumber(stored[field]);

  function line() {
    if (!today || field === "height_cm") return undefined;
    if (field === "weight_kg") {
      if (!saved.weight) return null;
      return changed ? `antes ${formatValue(field, saved.weight.kg)} kg` : `Registrado el ${shortDate(saved.weight.date, today)}`;
    }
    if (field !== "goal_kg") return recordLine(field, saved.records[field], changed, today);
    if (changed || draft.direction !== stored.direction) return undefined;
    return inheritedNote(saved.goalRow, saved.goal?.kg ?? null, { year: Number(today.slice(0, 4)), month: Number(today.slice(5, 7)) }) ?? undefined;
  }

  const weight = currentValue("weight_kg", draft.weight_kg);
  return {
    field,
    value: draft[field],
    fallback: field === "height_cm" || field === "goal_kg" ? "" : stored[field],
    error: errors[field],
    line: line(),
    start: field === "goal_kg" && weight !== null ? weight : undefined,
    onChange: (value: string) => set({ [field]: value })
  };
}
