"use client";

import { useId, useState } from "react";
import { ChevronRight, Ruler } from "lucide-react";
import { LIMITS, MEASURES, type Measure, type ValueKey } from "@/lib/profile";
import { BodyFigure } from "./BodyFigure";
import { fieldProps } from "./fields";
import { bodyOf } from "./figure-geometry";
import { GoalDirection } from "./GoalDirection";
import { HeightRuler } from "./HeightRuler";
import { NumberField } from "./NumberField";
import type { FormProps } from "./ProfileView";
import { WeightDial } from "./WeightDial";

// "Medidas corporales": height, weight, the weight goal (metric-dials-goal's rules) and the four measurements.
export function BodyCard({ onMeasure, ...form }: FormProps & { onMeasure: (key?: ValueKey) => void }) {
  const { draft, saved, set } = form;
  const id = useId();
  const hasGoal = draft.goal_kg !== "" || draft.direction !== null;
  const { drawn, measured } = bodyOf(draft, saved);
  // The measurement whose ring is lit: the one pointed at, else the last one focused or tapped (REQ-19).
  const [selected, setSelected] = useState<Measure | null>(null);
  const [pointed, setPointed] = useState<Measure | null>(null);
  const active = pointed ?? selected;

  /** A value's name names its field and opens Medirme on it (REQ-21). */
  const name = (field: ValueKey) => (
    <button type="button" className="pf-name" title="Medir con la cinta" onClick={() => onMeasure(field)}>
      <span id={`${id}-${field}`}>{LIMITS[field].label}</span> <ChevronRight size={16} aria-hidden />
    </button>
  );
  const number = (field: ValueKey) => <NumberField {...fieldProps(field, form)} labelledBy={`${id}-${field}`} active={active === field} />;

  return (
    <section className="pf-card pf-body" aria-labelledby={`${id}-title`}>
      <div className="pf-body-in">
        <h2 id={`${id}-title`}>
          <span className="nt-icon-badge" aria-hidden><Ruler /></span> Medidas corporales
        </h2>
        <div className="pf-figure-column">
          <BodyFigure drawn={drawn} measured={measured} active={active} onPick={setSelected} />
          <button type="button" className="pf-primary nt-glass is-ink" onClick={() => onMeasure()}>Medirme</button>
        </div>
        <div className="pf-panel">
          <div>
            {name("height_cm")}
            {number("height_cm")}
            <HeightRuler labelledBy={`${id}-height_cm`} value={draft.height_cm} onChange={(height_cm) => set({ height_cm })} />
          </div>

          <div className="pf-turn">
            <WeightDial field="weight_kg" labelledBy={`${id}-weight_kg`} value={draft.weight_kg} other={draft.goal_kg} emptyText="Sin registro de peso" onChange={(weight_kg) => set({ weight_kg })} />
            <div>
              {name("weight_kg")}
              {number("weight_kg")}
            </div>
          </div>

          <div className="pf-goal pf-turn" id="meta-de-peso" role="group" aria-labelledby={`${id}-goal_kg`}>
            <WeightDial field="goal_kg" labelledBy={`${id}-goal_kg`} value={draft.goal_kg} other={draft.weight_kg} emptyText="Sin meta" onChange={(goal_kg) => set({ goal_kg })} />
            <div className="pf-goal-form">
              <h3>{name("goal_kg")}</h3>
              <GoalDirection {...form} />
              {number("goal_kg")}
              {/* aria-disabled, not hidden: removing the goal would otherwise drop focus to <body>. */}
              <button type="button" className="pf-link is-quiet" aria-disabled={!hasGoal || undefined} onClick={() => hasGoal && set({ goal_kg: "", direction: null })}>Quitar meta</button>
            </div>
          </div>

          <div className="pf-two">
            {MEASURES.map((field) => (
              <div key={field} onFocus={() => setSelected(field)} onPointerEnter={(event) => event.pointerType === "mouse" && setPointed(field)} onPointerLeave={() => setPointed(null)}>
                {name(field)}
                {number(field)}
              </div>
            ))}
          </div>
        </div>
      </div>
    </section>
  );
}
