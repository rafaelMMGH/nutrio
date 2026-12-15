"use client";

import { useId, useRef, useState } from "react";
import { Ruler } from "lucide-react";
import { draftOf, formatValue, MEASURES, parseNumber, recordLine, shortDate, type Measure } from "@/lib/profile";
import { inheritedNote, type Direction } from "@/lib/weight-goal";
import { BodyFigure } from "./BodyFigure";
import { bodyOf } from "./figure-geometry";
import { HeightRuler } from "./HeightRuler";
import { NumberField } from "./NumberField";
import type { FormProps } from "./ProfileView";
import { WeightDial } from "./WeightDial";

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

  const { drawn, measured } = bodyOf(draft, saved);
  // The measurement whose ring is lit: the one pointed at, else the last one focused or tapped (REQ-19).
  const [selected, setSelected] = useState<Measure | null>(null);
  const [pointed, setPointed] = useState<Measure | null>(null);
  const active = pointed ?? selected;

  return (
    <section className="pf-card pf-body" aria-labelledby={`${id}-title`}>
      <div className="pf-body-in">
        <h2 id={`${id}-title`}>
          <span className="nt-icon-badge" aria-hidden><Ruler /></span> Medidas corporales
        </h2>
        <BodyFigure drawn={drawn} measured={measured} active={active} onPick={setSelected} />
        <div className="pf-panel">
          <div className="pf-height">
            <NumberField field="height_cm" labelId={`${id}-height`} value={draft.height_cm} fallback="" error={errors.height_cm} onChange={(height_cm) => set({ height_cm })} />
            <HeightRuler labelledBy={`${id}-height`} value={draft.height_cm} onChange={(height_cm) => set({ height_cm })} />
          </div>

          <div className="pf-turn">
            <WeightDial field="weight_kg" labelledBy={`${id}-weight`} value={draft.weight_kg} other={draft.goal_kg} emptyText="Sin registro de peso" onChange={(weight_kg) => set({ weight_kg })} />
            <NumberField field="weight_kg" labelId={`${id}-weight`} value={draft.weight_kg} fallback={stored.weight_kg} error={errors.weight_kg} onChange={(weight_kg) => set({ weight_kg })} line={weightLine()} />
          </div>

          <div className="pf-goal pf-turn" id="meta-de-peso" role="group" aria-labelledby={`${id}-goal`}>
            <WeightDial field="goal_kg" labelledBy={`${id}-goal`} value={draft.goal_kg} other={draft.weight_kg} emptyText="Sin meta" onChange={(goal_kg) => set({ goal_kg })} />
            <div className="pf-goal-form">
              <h3 id={`${id}-goal`}>Meta de peso</h3>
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
              <NumberField field="goal_kg" value={draft.goal_kg} fallback="" labelledBy={`${id}-goal`} start={weight === null || Number.isNaN(weight) ? undefined : weight} error={errors.goal_kg} onChange={(goal_kg) => set({ goal_kg })} line={inherited ?? undefined} />
              {opposite && <button type="button" className="pf-link" onClick={() => change(opposite.value)}>Cambiar a {opposite.label}</button>}
              {/* aria-disabled, not hidden: removing the goal would otherwise drop focus to <body>. */}
              <button type="button" className="pf-link is-quiet" aria-disabled={!hasGoal || undefined} onClick={() => hasGoal && set({ goal_kg: "", direction: null })}>Quitar meta</button>
            </div>
          </div>

          <div className="pf-two">
            {MEASURES.map((field) => (
              <div key={field} onFocus={() => setSelected(field)} onPointerEnter={(event) => event.pointerType === "mouse" && setPointed(field)} onPointerLeave={() => setPointed(null)}>
                <NumberField
                  field={field}
                  value={draft[field]}
                  fallback={stored[field]}
                  error={errors[field]}
                  active={active === field}
                  onChange={(value) => set({ [field]: value })}
                  line={today && recordLine(field, saved.records[field], parseNumber(draft[field]) !== parseNumber(stored[field]), today)}
                />
              </div>
            ))}
          </div>
        </div>
      </div>
    </section>
  );
}
