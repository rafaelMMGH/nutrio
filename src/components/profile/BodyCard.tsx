"use client";

import { useId, useRef } from "react";
import { Ruler } from "lucide-react";
import { draftOf, formatValue, MEASURES, parseNumber, recordLine, shortDate } from "@/lib/profile";
import { inheritedNote, type Direction } from "@/lib/weight-goal";
import { NumberField } from "./NumberField";
import type { FormProps } from "./ProfileView";

const CHOICES: { value: Direction; label: string }[] = [
  { value: "lose", label: "Disminuir" },
  { value: "gain", label: "Aumentar" }
];

// "Medidas corporales": height, weight, the weight goal (metric-dials-goal's rules) and the four measurements.
export function BodyCard({ draft, saved, errors, today, set }: FormProps) {
  const id = useId();
  const choices = useRef<HTMLFieldSetElement>(null);
  const stored = draftOf(saved);
  const weight = parseNumber(draft.weight_kg);
  const goal = parseNumber(draft.goal_kg);
  const hasGoal = draft.goal_kg !== "" || draft.direction !== null;
  const goalChanged = draft.goal_kg !== stored.goal_kg || draft.direction !== stored.direction;
  const inherited = today && !goalChanged ? inheritedNote(saved.goalRow, saved.goal?.kg ?? null, { year: Number(today.slice(0, 4)), month: Number(today.slice(5, 7)) }) : null;
  // A goal on the wrong side of the weight is fine with the other direction; an equal one is not.
  const opposite = errors.goal_kg?.startsWith("Para ") && goal !== weight ? CHOICES.find((choice) => choice.value !== draft.direction) : undefined;

  /** The button goes away with its refusal, so focus moves to the choice it made. */
  function change(direction: Direction) {
    set({ direction });
    choices.current?.querySelector<HTMLInputElement>(`[value="${direction}"]`)?.focus();
  }

  function weightLine() {
    if (!saved.weight || !today) return null;
    if (parseNumber(draft.weight_kg) !== parseNumber(stored.weight_kg)) return `antes ${formatValue("weight_kg", saved.weight.kg)} kg`;
    return `Registrado el ${shortDate(saved.weight.date, today)}`;
  }

  return (
    <section className="pf-card is-sky" aria-labelledby={`${id}-title`}>
      <h2 id={`${id}-title`}>
        <span className="nt-icon-badge" aria-hidden><Ruler /></span> Medidas corporales
      </h2>
      <div className="pf-panel">
        <div className="pf-two">
          <NumberField field="height_cm" value={draft.height_cm} fallback="" error={errors.height_cm} onChange={(height_cm) => set({ height_cm })} line={null} />
          <NumberField field="weight_kg" value={draft.weight_kg} fallback={stored.weight_kg} error={errors.weight_kg} onChange={(weight_kg) => set({ weight_kg })} line={weightLine()} />
        </div>

        <div className="pf-goal" id="meta-de-peso" role="group" aria-labelledby={`${id}-goal`}>
          <h3 id={`${id}-goal`}>Meta de peso</h3>
          <div className="pf-two">
            <fieldset ref={choices} className="pf-choice" aria-describedby={errors.direction ? `${id}-direction` : undefined} aria-invalid={errors.direction ? true : undefined}>
              <legend>Objetivo</legend>
              {CHOICES.map((choice, index) => (
                <label key={choice.value}>
                  <input type="radio" name="direction" value={choice.value} data-field={index === 0 ? "direction" : undefined} checked={draft.direction === choice.value} onChange={() => set({ direction: choice.value })} />
                  <span>{choice.label}</span>
                </label>
              ))}
              {errors.direction && <p id={`${id}-direction`} className="pf-error">{errors.direction}</p>}
            </fieldset>
            <div className="pf-goal-value">
              <NumberField field="goal_kg" value={draft.goal_kg} fallback="" labelledBy={`${id}-goal`} start={weight === null || Number.isNaN(weight) ? undefined : weight} error={errors.goal_kg} onChange={(goal_kg) => set({ goal_kg })} line={inherited} />
              {opposite && <button type="button" className="pf-link" onClick={() => change(opposite.value)}>Cambiar a {opposite.label}</button>}
            </div>
          </div>
          {/* aria-disabled, not hidden: removing the goal would otherwise drop focus to <body>. */}
          <button type="button" className="pf-link" aria-disabled={!hasGoal || undefined} onClick={() => hasGoal && set({ goal_kg: "", direction: null })}>Quitar meta</button>
        </div>

        <div className="pf-two">
          {MEASURES.map((field) => (
            <NumberField
              key={field}
              field={field}
              value={draft[field]}
              fallback={stored[field]}
              error={errors[field]}
              onChange={(value) => set({ [field]: value })}
              line={today && recordLine(field, saved.records[field], parseNumber(draft[field]) !== parseNumber(stored[field]), today)}
            />
          ))}
        </div>
      </div>
    </section>
  );
}
