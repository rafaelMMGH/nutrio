"use client";

import { useEffect, useId, useRef, useState, type KeyboardEvent, type PointerEvent } from "react";
import { Minus, Plus } from "lucide-react";
import { createHold } from "@/components/nutrio/peso-logic";
import { formatValue, LIMITS, parseNumber, stepValue, type ValueKey } from "@/lib/profile";
import { isTenths } from "@/lib/weight-goal";

type Props = {
  field: ValueKey;
  value: string;
  /** The stored value as text: an emptied field goes back to it on leaving. Empty when it may stay empty. */
  fallback: string;
  onChange: (value: string) => void;
  line?: string | null;
  error?: string;
  /** What the first step from empty gives, when it is not the field's own start value. */
  start?: number;
  /** id of the visible name, when it is not the field's own label. */
  labelledBy?: string;
  /** id for the field's own label, so a dial or a ruler can share it. */
  labelId?: string;
  /** Highlighted with its ring on the figure. */
  active?: boolean;
};

// A typed number with − and + that move one step, repeat while held and stop at the limits (REQ-5).
export function NumberField({ field, value, fallback, onChange, line, error, start, labelledBy, labelId, active }: Props) {
  const id = useId();
  const { label, unit, min, max, step } = LIMITS[field];
  const current = parseNumber(value);

  // Holds outlive renders, so they read the latest value and handler here.
  const latest = useRef({ value, onChange, start });
  useEffect(() => {
    latest.current = { value, onChange, start };
  });
  function nudge(direction: 1 | -1) {
    const next = stepValue(field, parseNumber(latest.current.value), direction, latest.current.start);
    const text = formatValue(field, next);
    latest.current.value = text;
    latest.current.onChange(text);
    return direction === 1 ? next < max : next > min;
  }
  const [holds] = useState(() => ({ minus: createHold(() => nudge(-1)), plus: createHold(() => nudge(1)) }));
  useEffect(() => () => { holds.minus.stop(); holds.plus.stop(); }, [holds]);

  function stepProps(hold: typeof holds.minus, direction: 1 | -1) {
    const atLimit = current !== null && (direction === 1 ? current >= max : current <= min);
    return {
      type: "button" as const,
      className: "pf-step",
      "aria-label": `${direction === 1 ? "Subir" : "Bajar"} ${label.toLowerCase()} ${step} ${unit}`,
      // aria-disabled, never `disabled`: that would drop keyboard focus to <body> when a step reaches the limit.
      "aria-disabled": atLimit || undefined,
      onPointerDown: (event: PointerEvent) => event.button === 0 && !atLimit && hold.start(),
      onPointerUp: hold.stop,
      onPointerLeave: hold.stop,
      onPointerCancel: hold.stop,
      onBlur: hold.stop,
      // A pointer press already stepped on pointer down; a click with no pointer (Enter, Space, a screen reader) is one step.
      onClick: (event: { detail: number }) => event.detail === 0 && !atLimit && nudge(direction)
    };
  }

  function onKeyDown(event: KeyboardEvent) {
    if (event.key !== "ArrowUp" && event.key !== "ArrowDown") return;
    event.preventDefault();
    nudge(event.key === "ArrowUp" ? 1 : -1);
  }

  function onBlur() {
    if (current === null) return fallback && onChange(fallback);
    // Only a value that shows exactly is rewritten ("92,5" to "92.5"): 70.55 stays as typed for its message.
    if (!Number.isNaN(current) && isTenths(current)) onChange(formatValue(field, current));
  }

  const notes = [error && `${id}-error`, line && `${id}-line`].filter(Boolean).join(" ");
  return (
    <div className="pf-number" data-on={active ? "" : undefined}>
      {!labelledBy && <label id={labelId} htmlFor={id}>{label}</label>}
      <div className="pf-number-box">
        <button {...stepProps(holds.minus, -1)}><Minus size={18} aria-hidden /></button>
        <input id={id} data-field={field} type="text" inputMode="decimal" autoComplete="off" aria-labelledby={labelledBy} aria-invalid={error ? true : undefined} aria-describedby={notes || undefined} value={value} onChange={(event) => onChange(event.target.value)} onKeyDown={onKeyDown} onBlur={onBlur} />
        <span className="pf-unit">{unit}</span>
        <button {...stepProps(holds.plus, 1)}><Plus size={18} aria-hidden /></button>
      </div>
      {error && <p id={`${id}-error`} className="pf-error">{error}</p>}
      {line !== undefined && <p id={`${id}-line`} className="pf-line">{line}</p>}
    </div>
  );
}
