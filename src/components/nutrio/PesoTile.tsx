"use client";

import { useEffect, useId, useRef, useState, type CSSProperties } from "react";
import { toast } from "sonner";
import { formatKg, goalDirection, type GoalRow } from "@/lib/weight-goal";
import DetentDial from "./DetentDial";
import { showEndLabels } from "./dial-logic";
import { createGesture, createWeightQueue, pesoLimits, restingValue } from "./peso-logic";
import { useDialSize } from "./useDialSize";

type Props = {
  /** The latest saved weight (W), null before the first one. */
  weight: number | null;
  goal: number | null;
  /** The latest goal-history row, which gives the goal's direction. */
  row: GoalRow | null;
  today: string;
  save: (date: string, kg: number) => Promise<{ replaced_weight_kg: number | null }>;
};

/**
 * The Peso card: today's weight is turned on the dial (specs/metric-dials-peso). The rules live in peso-logic.ts; this
 * keeps what the dial shows, the limits (frozen while a gesture is under way, REQ-5) and the error toast.
 */
export function PesoTile({ weight, goal, row, today, save }: Props) {
  const labelId = useId();
  const tile = useRef<HTMLDivElement>(null);
  const size = useDialSize(tile);
  // Read by the queue, which outlives every render.
  const latest = useRef({ save, today });
  latest.current = { save, today };

  // What the dial shows: the value being turned, or the queue's (a failed save puts the confirmed one back).
  const [shown, setShown] = useState(weight);
  const [queue] = useState(() =>
    createWeightQueue({
      initial: weight,
      today: () => latest.current.today,
      save: async (kg) => {
        try {
          return await latest.current.save(latest.current.today, kg);
        } catch (error) {
          // The operation only: the weight is the user's data.
          console.error("[peso]", { op: "save-weight" }, error);
          throw error;
        }
      },
      // Deshacer arrives with its toast (T016).
      restore: () => Promise.reject(new Error("restore is not wired yet")),
      onChange: (state) => setShown(state.dial),
      onError: () => toast.error("No se pudo guardar tu peso. Intenta de nuevo.", { id: "nt-weight-error" }),
      onAnnounce: () => undefined,
    }),
  );
  const [gesture] = useState(() => createGesture({ commit: (kg) => queue.submit(kg), saved: () => queue.state.confirmed }));

  // The weight a refresh brought (another tab saved, or my own save landed): follow it while nothing of mine is turning.
  useEffect(() => {
    if (!gesture.active) queue.adopt(weight);
  }, [weight, queue, gesture]);

  // REQ-5: the limits follow the saved weight, never a turn. A pointer drag has not reached the gesture yet, so it has its own flag.
  const dragging = useRef(false);
  const { min: wantedMin, max: wantedMax } = pesoLimits(weight, goal, goalDirection(goal, row, weight));
  const [limits, setLimits] = useState({ min: wantedMin, max: wantedMax });
  useEffect(() => {
    if (!gesture.active && !dragging.current) setLimits((now) => (now.min === wantedMin && now.max === wantedMax ? now : { min: wantedMin, max: wantedMax }));
    // `shown` changes when a gesture commits or a save fails, the moments a frozen change can be applied.
  }, [wantedMin, wantedMax, shown, gesture]);

  const endLength = Math.max(String(limits.min).length, String(limits.max).length);
  const value = shown ?? restingValue(limits);

  return (
    <div ref={tile} className="nt-gauge-tile nt-dial-tile" style={{ "--nt-dial-accent": "var(--nt-orange)", "--nt-dial-n": 5 } as CSSProperties}>
      <DetentDial
        labelledBy={labelId}
        min={limits.min}
        max={limits.max}
        step={0.1}
        value={value}
        readout={shown === null ? "—" : formatKg(shown)}
        valueText={shown === null ? "Sin registro de peso" : `${formatKg(shown)} kg`}
        endLabels={size !== null && showEndLabels(size, endLength)}
        onValueChange={(kg, source) => {
          setShown(kg);
          if (source === "step") gesture.step(kg);
          else if (!gesture.active) dragging.current = true;
        }}
        onRelease={(target, moved) => {
          dragging.current = false;
          gesture.release(target, moved);
        }}
        onSettle={(kg) => gesture.settle(kg)}
      />
      <span id={labelId} className="sr-only">Peso</span>
      <span className="nt-gauge-label" aria-hidden="true">Peso (kg)</span>
      {/* Reserved so US2's goal line adds no height. */}
      <span className="nt-dial-line" aria-hidden="true" />
    </div>
  );
}
