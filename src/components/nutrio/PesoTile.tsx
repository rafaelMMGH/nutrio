"use client";

import Link from "next/link";
import { Fragment, useEffect, useId, useRef, useState, type CSSProperties, type MouseEvent, type PointerEvent } from "react";
import { toast } from "sonner";
import { formatKg, goalDirection, type GoalRow } from "@/lib/weight-goal";
import DetentDial from "./DetentDial";
import { showEndLabels } from "./dial-logic";
import { createGesture, createHold, createWeightQueue, goalMark, pesoLimits, pesoLine, restingValue } from "./peso-logic";
import { useDialSize } from "./useDialSize";
import { WeightToast } from "./WeightToast";

type Props = {
  /** The latest saved weight (W), null before the first one. */
  weight: number | null;
  goal: number | null;
  /** The latest goal-history row, which gives the goal's direction. */
  row: GoalRow | null;
  today: string;
  save: (date: string, kg: number, keepalive?: boolean) => Promise<{ replaced_weight_kg: number | null }>;
  /** Deshacer: puts back the weight the latest save replaced; throws when the server refuses. */
  restore: (date: string, body: { today: string; weight_kg: number | null }) => Promise<void>;
};

/**
 * The Peso card: today's weight is turned on the dial (specs/metric-dials-peso). The rules live in peso-logic.ts; this
 * keeps what the dial shows, the limits (frozen while a gesture is under way, REQ-5) and the error toast.
 */
export function PesoTile({ weight, goal, row, today, save, restore }: Props) {
  const labelId = useId();
  const tile = useRef<HTMLDivElement>(null);
  const size = useDialSize(tile);
  // Read by the queue, which outlives every render.
  const latest = useRef({ save, restore, today });
  latest.current = { save, restore, today };

  // The "Peso guardado" toast: a new id per save (a toast dismissed and shown again under one id would vanish with the old one),
  // closed when a newer save starts, when Deshacer is chosen, when its 8 s run out or when this tile goes.
  const savedToast = useRef<string | null>(null);
  const savedCount = useRef(0);
  // True from a success until the next save, so a refresh does not bring back a toast that expired.
  const offered = useRef(false);
  function closeSavedToast() {
    const id = savedToast.current;
    if (!id) return;
    savedToast.current = null;
    // Focus inside a toast that closes would fall to the page: put it back on the knob.
    if (document.querySelector("[data-nt-weight-toast]")?.contains(document.activeElement)) tile.current?.querySelector<HTMLElement>('[role="slider"]')?.focus();
    toast.dismiss(id);
  }
  useEffect(() => closeSavedToast, []);
  const [announcement, setAnnouncement] = useState("");

  // REQ-9: the save that leaving the page forces. `flushing` is true only while that request is being started (the queue
  // calls `save` synchronously), `quiet` makes the failure of a flushed request log without a toast: the tile is gone.
  const flushing = useRef(false);
  const quiet = useRef(false);
  const gone = useRef(false);

  // What the dial shows: the value being turned, or the queue's (a failed save puts the confirmed one back).
  const [shown, setShown] = useState(weight);
  const [queue] = useState(() =>
    createWeightQueue({
      initial: weight,
      today: () => latest.current.today,
      save: async (kg) => {
        const flush = flushing.current;
        try {
          return await latest.current.save(latest.current.today, kg, flush);
        } catch (error) {
          // The operation only: the weight is the user's data.
          console.error("[peso]", { op: flush ? "flush-weight" : "save-weight" }, error);
          quiet.current = flush;
          throw error;
        }
      },
      restore: async (body) => {
        try {
          await latest.current.restore(latest.current.today, body);
        } catch (error) {
          console.error("[peso]", { op: "undo-weight" }, error);
          throw error;
        }
      },
      onChange: (state) => {
        setShown(state.dial);
        if (!state.undo) {
          offered.current = false;
          closeSavedToast();
        } else if (!offered.current && !gone.current && state.confirmed !== null) {
          offered.current = true;
          const id = `nt-weight-saved-${++savedCount.current}`;
          savedToast.current = id;
          toast.custom(() => <WeightToast kg={formatKg(state.confirmed as number)} onUndo={() => void queue.undo()} onExpire={closeSavedToast} />, {
            id,
            duration: Infinity,
            dismissible: false,
          });
        }
      },
      onError: (kind) => {
        if (quiet.current) {
          quiet.current = false;
          return;
        }
        toast.error(kind === "save" ? "No se pudo guardar tu peso. Intenta de nuevo." : "No se pudo deshacer. Intenta de nuevo.", { id: "nt-weight-error" });
      },
      onAnnounce: () => setAnnounceTick((tick) => tick + 1),
    }),
  );
  const [gesture] = useState(() => createGesture({ commit: (kg) => queue.submit(kg), saved: () => queue.state.confirmed }));

  // REQ-9: leaving (another page of the app, or the tab closing) sends a pending or coasting weight at once.
  // shortcut: when a request is already in flight the flushed one waits for it and is not keepalive, so a tab closed in that window loses it; fine for a personal app.
  useEffect(() => {
    gone.current = false;
    const flush = () => {
      flushing.current = true;
      try {
        gesture.flush();
      } finally {
        flushing.current = false;
      }
    };
    window.addEventListener("pagehide", flush);
    return () => {
      window.removeEventListener("pagehide", flush);
      flush();
      gone.current = true;
    };
  }, [gesture]);

  // The weight a refresh brought (another tab saved, or my own save landed): follow it while nothing of mine is turning.
  // `announceTick` runs it once more after a successful Deshacer: the restored log can land while the queue is still busy, and
  // when today had no weight the dial must settle on the earlier one, not on a dash (REQ-11).
  const [announceTick, setAnnounceTick] = useState(0);
  useEffect(() => {
    if (!gesture.active) queue.adopt(weight);
  }, [weight, queue, gesture, announceTick]);

  // REQ-21: after a Deshacer the name and value are announced. `weight` already holds the restored (or earlier) weight here.
  useEffect(() => {
    if (announceTick) setAnnouncement(`Peso, ${weight === null ? "Sin registro de peso" : `${formatKg(weight)} kg`}`);
    // Only a new Deshacer announces; later changes of `weight` must stay silent.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [announceTick]);

  // REQ-5: the limits follow the saved weight, never a turn. A pointer drag has not reached the gesture yet, so it has its own flag.
  const dragging = useRef(false);
  const direction = goalDirection(goal, row, weight);
  const { min: wantedMin, max: wantedMax } = pesoLimits(weight, goal, direction);
  // REQ-24: the line follows the saved weight, never the turning one.
  const { parts, link } = pesoLine(weight, goal, direction);
  const [limits, setLimits] = useState({ min: wantedMin, max: wantedMax });
  useEffect(() => {
    if (!gesture.active && !dragging.current) setLimits((now) => (now.min === wantedMin && now.max === wantedMax ? now : { min: wantedMin, max: wantedMax }));
    // `shown` changes when a gesture commits or a save fails, the moments a frozen change can be applied.
  }, [wantedMin, wantedMax, shown, gesture]);

  const endLength = Math.max(String(limits.min).length, String(limits.max).length);
  const value = shown ?? restingValue(limits);

  // - / +: one step of a tenth, shared by a press, a hold and the keyboard. Refs, because a hold's timers outlive the render
  // that started them. Returns false when the step reached or hit a limit, which ends a hold (REQ-8, REQ-20).
  const turning = useRef({ value, limits });
  turning.current = { value, limits };
  function nudge(direction: 1 | -1) {
    const { value: now, limits: { min, max } } = turning.current;
    const next = (Math.round(now * 10) + direction) / 10;
    if (next < min || next > max) return false;
    turning.current.value = next;
    setShown(next);
    gesture.step(next);
    return next > min && next < max;
  }
  const [holds] = useState(() => ({ minus: createHold(() => nudge(-1)), plus: createHold(() => nudge(1)) }));
  useEffect(() => () => { holds.minus.stop(); holds.plus.stop(); }, [holds]);
  // aria-disabled, never `disabled`: that would drop keyboard focus to <body> when a hold reaches the limit (REQ-20).
  function stepProps(hold: typeof holds.minus, direction: 1 | -1) {
    return {
      type: "button" as const,
      "aria-disabled": direction === 1 ? value >= limits.max : value <= limits.min,
      onPointerDown: (event: PointerEvent) => event.button === 0 && hold.start(),
      onPointerUp: hold.stop,
      onPointerLeave: hold.stop,
      onPointerCancel: hold.stop,
      onBlur: hold.stop,
      // A pointer press already stepped on pointer down; a click with no pointer (Enter, Space) is one step.
      onClick: (event: MouseEvent) => event.detail === 0 && nudge(direction),
      onContextMenu: (event: MouseEvent) => event.preventDefault(),
    };
  }

  return (
    <div ref={tile} className="nt-gauge-tile nt-dial-tile nt-peso-tile" style={{ "--nt-dial-accent": "var(--nt-orange)", "--nt-dial-n": 5 } as CSSProperties}>
      <button className="nt-peso-step nt-peso-minus" aria-label="Bajar 0.1 kg" {...stepProps(holds.minus, -1)}>
        <svg aria-hidden="true" viewBox="0 0 24 24"><path d="M6 12h12" /></svg>
      </button>
      <DetentDial
        className="nt-peso-dial"
        labelledBy={labelId}
        min={limits.min}
        max={limits.max}
        step={0.1}
        value={value}
        readout={shown === null ? "—" : formatKg(shown)}
        valueText={shown === null ? "Sin registro de peso" : `${formatKg(shown)} kg`}
        endLabels={size !== null && showEndLabels(size, endLength)}
        mark={goalMark(goal, limits)}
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
      <button className="nt-peso-step nt-peso-plus" aria-label="Subir 0.1 kg" {...stepProps(holds.plus, 1)}>
        <svg aria-hidden="true" viewBox="0 0 24 24"><path d="M6 12h12M12 6v12" /></svg>
      </button>
      <span id={labelId} className="sr-only">Peso</span>
      <span role="status" className="sr-only">{announcement}</span>
      <span className="nt-gauge-label" aria-hidden="true">Peso (kg)</span>
      {/* REQ-24, REQ-27: the goal in words; each part breaks only at the separator. */}
      <span className="nt-dial-line">
        {parts.map((part, index) => (
          <Fragment key={part}>
            {index ? " · " : null}
            <span className="nt-peso-part">{part}</span>
          </Fragment>
        ))}
        {link ? (
          <>
            {parts.length ? " · " : null}
            <Link className="nt-peso-part" href="/settings#meta-de-peso">{link}</Link>
          </>
        ) : null}
      </span>
    </div>
  );
}
