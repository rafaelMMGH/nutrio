"use client";

import { useState } from "react";
import DetentDial from "@/components/nutrio/DetentDial";
import { formatValue, LIMITS, parseNumber } from "@/lib/profile";
import { dialWindow } from "./figure-geometry";

type Props = {
  field: "weight_kg" | "goal_kg";
  labelledBy: string;
  value: string;
  /** The other dial's value, drawn as this one's mark. */
  other: string;
  /** Read aloud when there is no value. */
  emptyText: string;
  onChange: (value: string) => void;
};

const { min: LOWEST, max: HIGHEST, start: START, step: STEP } = LIMITS.weight_kg;
const inRange = (text: string) => {
  const value = parseNumber(text);
  return value !== null && value >= LOWEST && value <= HIGHEST ? value : null;
};

// A weight turned on a dial (REQ-20): the same draft value as the field beside it.
export function WeightDial({ field, labelledBy, value, other, emptyText, onChange }: Props) {
  const current = inRange(value);
  const marked = inRange(other);
  // With no value the needle rests where the first turn starts from.
  const shown = current ?? marked ?? START;
  const [from, setFrom] = useState(() => dialWindow(shown, marked));
  const [turning, setTurning] = useState(false);
  // The scale moves only between gestures: under the finger it would change what the same turn means.
  const next = turning ? from : dialWindow(shown, marked, from);
  if (next !== from) setFrom(next);
  return (
    <DetentDial
      className="pf-dial"
      labelledBy={labelledBy}
      min={next}
      max={next + 30}
      step={STEP}
      page={STEP * 10}
      value={shown}
      readout={current === null ? "—" : formatValue(field, current)}
      valueText={current === null ? emptyText : `${formatValue(field, current)} kg`}
      mark={marked === null ? null : Math.min(next + 30, Math.max(next, marked))}
      onValueChange={(kg, source) => {
        if (source === "pointer") setTurning(true);
        onChange(formatValue(field, kg));
      }}
      onSettle={() => setTurning(false)}
    />
  );
}
