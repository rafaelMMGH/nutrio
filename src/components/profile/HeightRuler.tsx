"use client";

import { useRef, type KeyboardEvent, type PointerEvent } from "react";
import { LIMITS, parseNumber } from "@/lib/profile";

const { min: MIN, max: MAX, start: START } = LIMITS.height_cm;
/** Distance from the ruler's edge to its first and last mark, px; the same number as in profile.css. */
const PAD = 14;
const KEYS: Record<string, number> = { ArrowRight: 1, ArrowUp: 1, ArrowLeft: -1, ArrowDown: -1, PageUp: 10, PageDown: -10, Home: -MAX, End: MAX };

// The height on a ruler (REQ-20): the same draft value as the field under it.
export function HeightRuler({ labelledBy, value, onChange }: { labelledBy: string; value: string; onChange: (value: string) => void }) {
  const typed = parseNumber(value);
  const current = typed !== null && typed >= MIN && typed <= MAX ? Math.round(typed) : null;
  const shown = current ?? START;
  const move = (height: number) => onChange(String(Math.min(MAX, Math.max(MIN, Math.round(height)))));

  const drag = useRef<{ id: number; moved: boolean } | null>(null);
  function moveTo(event: PointerEvent<HTMLDivElement>) {
    const box = event.currentTarget.getBoundingClientRect();
    move(MIN + ((event.clientX - box.left - PAD) / (box.width - PAD * 2)) * (MAX - MIN));
  }
  function onPointerDown(event: PointerEvent<HTMLDivElement>) {
    if (drag.current || event.button !== 0) return;
    drag.current = { id: event.pointerId, moved: false };
    event.currentTarget.setPointerCapture(event.pointerId);
    // A finger may be about to scroll the page: it counts once it moves sideways, or as a tap when it lifts.
    if (event.pointerType === "mouse") moveTo(event);
  }
  function onPointerMove(event: PointerEvent<HTMLDivElement>) {
    if (drag.current?.id !== event.pointerId) return;
    drag.current.moved = true;
    moveTo(event);
  }
  function onPointerUp(event: PointerEvent<HTMLDivElement>) {
    if (drag.current?.id !== event.pointerId) return;
    if (!drag.current.moved) moveTo(event);
    drag.current = null;
  }
  function onKeyDown(event: KeyboardEvent) {
    const steps = KEYS[event.key];
    if (!steps) return;
    event.preventDefault();
    move(shown + steps);
  }

  return (
    <div
      className="pf-ruler"
      role="slider"
      tabIndex={0}
      aria-labelledby={labelledBy}
      aria-valuemin={MIN}
      aria-valuemax={MAX}
      aria-valuenow={shown}
      aria-valuetext={current === null ? "Sin estatura" : `${current} cm`}
      onKeyDown={onKeyDown}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={onPointerUp}
      onPointerCancel={() => (drag.current = null)}
    >
      <span className="pf-ruler-marks" aria-hidden />
      <span className="pf-ruler-needle" data-empty={current === null ? "" : undefined} style={{ left: `calc(${PAD}px + (100% - ${PAD * 2}px) * ${(shown - MIN) / (MAX - MIN)})` }} aria-hidden />
    </div>
  );
}
