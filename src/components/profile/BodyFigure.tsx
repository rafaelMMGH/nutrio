"use client";

import { useEffect, useRef } from "react";
import { formatValue, LIMITS, MEASURES, type Measure } from "@/lib/profile";
import { createFigure } from "./figure-canvas";
import type { Body } from "./figure-geometry";

type Props = {
  drawn: Body;
  measured: Record<Measure, number | null>;
  active: Measure | null;
  /** Medirme: close to the active measurement, with no labels. */
  zoomed?: boolean;
  onPick: (key: Measure) => void;
};

// The figure drawn from the measurements (REQ-18, REQ-19). Screen readers get its text alternative; the labels repeat it.
export function BodyFigure({ drawn, measured, active, zoomed = false, onPick }: Props) {
  const host = useRef<HTMLDivElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const labels = useRef({} as Partial<Record<Measure, HTMLElement>>);
  const figure = useRef<ReturnType<typeof createFigure>>(null);
  const latest = useRef({ drawn, active, onPick });
  useEffect(() => {
    latest.current = { drawn, active, onPick };
    figure.current?.show(drawn, active);
  });
  useEffect(() => {
    if (!host.current || !canvas.current) return;
    figure.current = createFigure(host.current, canvas.current, labels.current, latest.current.drawn, zoomed, (key) => latest.current.onPick(key));
    figure.current?.show(latest.current.drawn, latest.current.active);
    return () => figure.current?.destroy();
  }, [zoomed]);

  const text = (key: Measure) => (measured[key] === null ? "Sin medida" : `${formatValue(key, measured[key])} cm`);
  const description = MEASURES.map((key) => `${LIMITS[key].label.toLowerCase()} ${text(key).toLowerCase()}`).join(", ");
  return (
    <div ref={host} className="pf-figure">
      <canvas ref={canvas} role="img" aria-label={`Figura con tus medidas: ${description}`} />
      {!zoomed && MEASURES.map((key) => (
        <span key={key} ref={(node) => { if (node) labels.current[key] = node; }} className="pf-tag" data-key={key} data-on={active === key ? "" : undefined} aria-hidden>
          <small>{LIMITS[key].label}</small>
          <b>{text(key)}</b>
        </span>
      ))}
      {!zoomed && <small className="pf-figure-hint" aria-hidden>Arrastra para girar</small>}
    </div>
  );
}
