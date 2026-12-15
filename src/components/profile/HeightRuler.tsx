"use client";

import { useRef, type KeyboardEvent, type PointerEvent } from "react";
import { keyStep, LIMITS, settle } from "@/lib/profile";
import { currentValue } from "./fields";

const { min: MIN, max: MAX, start: START } = LIMITS.height_cm;
/** Distance from the ruler's edge to its first and last mark, px; the same number as in profile.css. */
const PAD = 14;

// The height on a ruler (REQ-20): the same draft value as the field under it.
export function HeightRuler({ labelledBy, value, onChange }: { labelledBy: string; value: string; onChange: (value: string) => void }) {
  const current = currentValue("height_cm", value);
  const shown = current ?? START;

  const drag = useRef<{ id: number; moved: boolean } | null>(null);
  function moveTo(event: PointerEvent<HTMLDivElement>) {
    const box = event.currentTarget.getBoundingClientRect();
    onChange(String(settle("height_cm", MIN + ((event.clientX - box.left - PAD) / (box.width - PAD * 2)) * (MAX - MIN))));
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
    const next = keyStep("height_cm", shown, event.key);
    if (next === null) return;
    event.preventDefault();
    onChange(String(next));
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
