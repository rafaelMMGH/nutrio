"use client";

import { useEffect, useRef, type KeyboardEvent, type Ref } from "react";
import { formatValue, keyStep, LIMITS, type ValueKey } from "@/lib/profile";
import { currentValue, describeValue } from "./fields";
import { createTape, type TapeView } from "./tape-canvas";

type Props = {
  ref?: Ref<HTMLDivElement>;
  field: ValueKey;
  value: string;
  saved: string;
  start?: number;
  labelledBy: string;
  describedBy: string;
  onChange: (value: string) => void;
};

// The tape of Medirme (REQ-23): a slider over the same draft value as the number above it.
export function MeasuringTape({ ref, field, value, saved, start, labelledBy, describedBy, onChange }: Props) {
  const host = useRef<HTMLDivElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const tape = useRef<ReturnType<typeof createTape>>(null);
  const current = currentValue(field, value);
  const shown = current ?? start ?? LIMITS[field].start;
  const latest = useRef({} as { view: TapeView; change: (value: number) => void });
  useEffect(() => {
    latest.current = { view: { key: field, at: shown, empty: current === null, saved: currentValue(field, saved) }, change: (next) => onChange(formatValue(field, next)) };
    tape.current?.show(latest.current.view);
  });
  useEffect(() => {
    if (!host.current || !canvas.current) return;
    tape.current = createTape(host.current, canvas.current, latest.current.view, (next) => latest.current.change(next));
    tape.current?.show(latest.current.view);
    return () => tape.current?.destroy();
  }, []);

  function onKeyDown(event: KeyboardEvent) {
    const next = keyStep(field, shown, event.key);
    if (next === null) return;
    event.preventDefault();
    onChange(formatValue(field, next));
  }

  const { min, max } = LIMITS[field];
  return (
    <div ref={ref} className="pf-tape" role="slider" tabIndex={0} aria-labelledby={labelledBy} aria-describedby={describedBy} aria-valuemin={min} aria-valuemax={max} aria-valuenow={shown} aria-valuetext={describeValue(field, value)} onKeyDown={onKeyDown}>
      <div ref={host} className="pf-tape-band">
        <canvas ref={canvas} aria-hidden />
      </div>
    </div>
  );
}
