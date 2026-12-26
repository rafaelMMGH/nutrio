"use client";

import { useId, useRef } from "react";
import { parseNumber } from "@/lib/profile";
import type { Direction } from "@/lib/weight-goal";
import type { FormProps } from "./ProfileView";

const CHOICES: { value: Direction; label: string }[] = [
  { value: "lose", label: "Disminuir" },
  { value: "gain", label: "Aumentar" }
];

// "Objetivo" of the weight goal, with the other direction one tap away when the goal is on the wrong side (REQ-9).
export function GoalDirection({ draft, errors, set }: FormProps) {
  const id = useId();
  const choices = useRef<HTMLFieldSetElement>(null);
  // An equal goal and weight is wrong in both directions.
  const opposite = errors.goal_kg?.startsWith("Para ") && parseNumber(draft.goal_kg) !== parseNumber(draft.weight_kg) ? CHOICES.find((choice) => choice.value !== draft.direction) : undefined;

  /** The button goes away with its refusal, so focus moves to the choice it made. */
  function change(direction: Direction) {
    set({ direction });
    choices.current?.querySelector<HTMLInputElement>(`[value="${direction}"]`)?.focus();
  }

  return (
    <>
      <fieldset ref={choices} className="pf-choice" aria-describedby={errors.direction ? id : undefined} aria-invalid={errors.direction ? true : undefined}>
        <legend>Objetivo</legend>
        {CHOICES.map((choice, index) => (
          <label key={choice.value}>
            {/* The page and Medirme can both be mounted: one name each, or the browser would treat them as one group. */}
            <input type="radio" name={`direction${id}`} value={choice.value} data-field={index === 0 ? "direction" : undefined} checked={draft.direction === choice.value} onChange={() => set({ direction: choice.value })} />
            <span>{choice.label}</span>
          </label>
        ))}
        {errors.direction && <p id={id} className="pf-error">{errors.direction}</p>}
      </fieldset>
      {opposite && <button type="button" className="pf-link" onClick={() => change(opposite.value)}>Cambiar a {opposite.label}</button>}
    </>
  );
}
