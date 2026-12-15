"use client";

import { useEffect, useId, useRef } from "react";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { draftOf, LIMITS, MEASURES, VALUES, type Measure, type ValueKey } from "@/lib/profile";
import { BodyFigure } from "./BodyFigure";
import { describeValue, fieldProps, HELP } from "./fields";
import { bodyOf } from "./figure-geometry";
import { GoalDirection } from "./GoalDirection";
import { MeasuringTape } from "./MeasuringTape";
import { NumberField } from "./NumberField";
import type { FormProps } from "./ProfileView";

type Props = FormProps & { field: ValueKey; onField: (key: ValueKey) => void; onDone: () => void };

const asMeasure = (field: ValueKey) => MEASURES.find((key) => key === field) ?? null;

// Medirme (REQ-21 to REQ-23): one value at a time over the page's own draft, so its "Guardar" and "Descartar" are the same.
export function Medirme({ field, onField, onDone, ...form }: Props) {
  const id = useId();
  const section = useRef<HTMLElement>(null);
  const tape = useRef<HTMLDivElement>(null);
  const list = useRef<HTMLElement>(null);
  const { drawn, measured } = bodyOf(form.draft, form.saved);
  const { line, ...props } = fieldProps(field, form);
  const go = (by: number) => onField(VALUES[(VALUES.indexOf(field) + by + VALUES.length) % VALUES.length]);

  // The tape, not the number: focusing the number would bring up the phone's keyboard.
  useEffect(() => {
    section.current?.scrollIntoView();
    tape.current?.focus({ preventScroll: true });
  }, []);
  // On a phone the list scrolls sideways: keep the current value in sight, without moving the page.
  useEffect(() => {
    const [box, item] = [list.current, list.current?.querySelector<HTMLElement>("[aria-current]")];
    if (box && item) box.scrollTo({ left: item.offsetLeft - (box.clientWidth - item.offsetWidth) / 2 });
  }, [field]);

  return (
    <section ref={section} className="pf-measure" aria-labelledby={`${id}-title`}>
      <div className="pf-measure-head">
        <h2 id={`${id}-title`}>Medirme</h2>
        <button type="button" className="pf-done nt-glass" onClick={onDone}>Listo</button>
      </div>
      <div className="pf-stage">
        <nav ref={list} className="pf-list" aria-label="Medidas">
          {VALUES.map((key) => (
            <button key={key} type="button" aria-current={key === field ? "true" : undefined} onClick={() => onField(key)}>
              <span>{LIMITS[key].label}</span>
              <small>{describeValue(key, form.draft[key])}</small>
            </button>
          ))}
        </nav>
        <BodyFigure drawn={drawn} measured={measured} active={asMeasure(field)} zoomed onPick={(key: Measure) => onField(key)} />
        <div className="pf-reading">
          <div className="pf-reading-head">
            <h3 id={`${id}-name`}>{LIMITS[field].label}</h3>
            <button type="button" className="pf-round nt-glass" aria-label="Medida anterior" onClick={() => go(-1)}><ChevronLeft size={20} aria-hidden /></button>
            <button type="button" className="pf-round nt-glass" aria-label="Medida siguiente" onClick={() => go(1)}><ChevronRight size={20} aria-hidden /></button>
          </div>
          <NumberField key={field} {...props} line={line ?? null} labelledBy={`${id}-name`} />
          <p id={`${id}-help`}>{HELP[field]}</p>
          {field === "goal_kg" && <GoalDirection {...form} />}
        </div>
      </div>
      <MeasuringTape ref={tape} field={field} value={form.draft[field]} saved={draftOf(form.saved)[field]} start={props.start} labelledBy={`${id}-name`} describedBy={`${id}-help`} onChange={props.onChange} />
      {/* The list and the arrows keep the focus, so the new value is announced here. */}
      <p className="sr-only" role="status">{LIMITS[field].label}</p>
    </section>
  );
}
