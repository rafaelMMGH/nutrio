"use client";

import { FormEvent, useEffect, useId, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { api } from "@/lib/client/api";
import { formatKg, goalDirection, inheritedNote, validateGoal, type Direction, type GoalRefusal } from "@/lib/weight-goal";
import "./weight-goal.css";

type Row = { year: number; month: number; goal_kg: number; direction: Direction };
type Props = { goal: number | null; row: Row | null; weight: number | null };
type Refusals = Partial<Record<GoalRefusal["field"], string>>;

const CHOICES: { value: Direction; label: string }[] = [
  { value: "gain", label: "Aumentar" },
  { value: "lose", label: "Disminuir" }
];

// "Meta de peso" (metric-dials-goal): sets, replaces and removes the weight goal. Every rule comes from weight-goal.ts,
// the same one the goals route applies, so the form and the server agree.
export function WeightGoalForm({ goal, row, weight }: Props) {
  const router = useRouter();
  const ids = { direction: useId(), goal: useId() };
  const [direction, setDirection] = useState<Direction | null>(() => goalDirection(goal, row, weight));
  const [text, setText] = useState(goal === null ? "" : String(goal));
  const [hasGoal, setHasGoal] = useState(goal !== null);
  const [refusals, setRefusals] = useState<Refusals>({});
  const [busy, setBusy] = useState(false);
  // The browser's month decides "this month" (REQ-2); read after mount so the server render and the first client render agree.
  const [today, setToday] = useState<{ year: number; month: number } | null>(null);
  const choiceRef = useRef<HTMLFieldSetElement>(null);
  const fieldRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    const date = new Date();
    setToday({ year: date.getFullYear(), month: date.getMonth() + 1 });
  }, []);
  // The server's view after a refresh (a save, a removal or another tab) replaces what the form shows.
  useEffect(() => {
    setHasGoal(goal !== null);
  }, [goal]);

  const note = today ? inheritedNote(row, goal, today) : null;

  async function save(event: FormEvent) {
    event.preventDefault();
    if (busy || !today) return;
    const found = validateGoal({ direction, goal: text, weight });
    if (found.length) {
      setRefusals(Object.fromEntries(found.map((item) => [item.field, item.message])));
      if (found[0].field === "direction") choiceRef.current?.querySelector<HTMLInputElement>("input")?.focus();
      else fieldRef.current?.focus();
      return;
    }
    setRefusals({});
    setBusy(true);
    try {
      await api("/api/goals", { method: "PUT", body: JSON.stringify({ weight_goal_kg: Number(text), direction, year: today.year, month: today.month }) });
      setHasGoal(true);
      toast.success("Meta guardada");
      router.refresh();
    } catch (error) {
      // The operation and the error only: never the typed value (NFR Privacy).
      console.error("[meta-de-peso]", { op: "save-goal" }, error);
      toast.error("No se pudo guardar tu meta");
    } finally {
      setBusy(false);
    }
  }

  async function remove() {
    if (busy || !hasGoal) return;
    setBusy(true);
    try {
      await api("/api/goals", { method: "PUT", body: JSON.stringify({ weight_goal_kg: null }) });
      setDirection(null);
      setText("");
      setRefusals({});
      setHasGoal(false);
      toast.success("Meta quitada");
      router.refresh();
    } catch (error) {
      console.error("[meta-de-peso]", { op: "remove-goal" }, error);
      toast.error("No se pudo quitar tu meta");
    } finally {
      setBusy(false);
    }
  }

  return (
    <article className="card wg" id="meta-de-peso">
      <h2>Meta de peso</h2>
      <p className="wg-current">{weight === null ? "Aún no registras tu peso." : `Tu peso actual: ${formatKg(weight)} kg`}</p>
      <form className="wg-form" onSubmit={save} noValidate>
        <fieldset
          ref={choiceRef}
          className="wg-choice"
          aria-describedby={refusals.direction ? ids.direction : undefined}
          aria-invalid={refusals.direction ? true : undefined}
        >
          <legend>Objetivo</legend>
          {CHOICES.map((choice) => (
            <label key={choice.value} className="wg-radio">
              <input
                type="radio"
                name="direction"
                checked={direction === choice.value}
                onChange={() => {
                  setDirection(choice.value);
                  setRefusals((current) => ({ ...current, direction: undefined }));
                }}
              />
              {choice.label}
            </label>
          ))}
        </fieldset>
        {refusals.direction && <p id={ids.direction} className="wg-error">{refusals.direction}</p>}
        <label>
          Meta (kg)
          <input
            ref={fieldRef}
            type="number"
            inputMode="decimal"
            min={30}
            max={150}
            step={0.1}
            value={text}
            placeholder="70"
            aria-describedby={refusals.goal ? ids.goal : undefined}
            aria-invalid={refusals.goal ? true : undefined}
            onChange={(event) => {
              setText(event.target.value);
              setRefusals((current) => ({ ...current, goal: undefined }));
            }}
          />
        </label>
        {refusals.goal && <p id={ids.goal} className="wg-error">{refusals.goal}</p>}
        {note && <p className="wg-note">{note}</p>}
        {/* aria-disabled, not disabled: a button that disables itself while focused would drop focus to <body> (REQ-11). */}
        <div className="wg-actions">
          <Button type="submit" aria-disabled={busy || undefined} className="wg-button">Guardar meta</Button>
          <Button type="button" variant="outline" aria-disabled={busy || !hasGoal || undefined} className="wg-button" onClick={remove}>Quitar meta</Button>
        </div>
      </form>
    </article>
  );
}
