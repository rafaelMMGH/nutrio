"use client";

import { useEffect, useRef } from "react";

/** How long the toast stays when nothing holds it (REQ-9). */
const SHOWN_FOR = 8_000;

type Props = {
  /** The saved weight, already formatted ("71.5"). */
  kg: string;
  onUndo: () => void;
  /** The 8 seconds ran out. */
  onExpire: () => void;
};

/**
 * "Peso guardado: 71.5 kg · Deshacer" (specs/metric-dials-peso REQ-9). Its own timer, because sonner's cannot be held by
 * keyboard focus: it pauses while the pointer or focus is on the toast and resumes with what was left.
 * `data-dismissible="false"` keeps sonner from remembering the element focus came from, so Tab leaves forward.
 */
export function WeightToast({ kg, onUndo, onExpire }: Props) {
  const expire = useRef(onExpire);
  expire.current = onExpire;
  const timer = useRef<{ handle?: ReturnType<typeof setTimeout>; left: number; since: number }>({ left: SHOWN_FOR, since: 0 });
  const holds = useRef(new Set<"pointer" | "focus">());

  function run() {
    const t = timer.current;
    t.since = Date.now();
    t.handle = setTimeout(() => expire.current(), t.left);
  }
  function hold(kind: "pointer" | "focus") {
    const t = timer.current;
    if (holds.current.size === 0) {
      clearTimeout(t.handle);
      t.left -= Date.now() - t.since;
    }
    holds.current.add(kind);
  }
  function release(kind: "pointer" | "focus") {
    if (holds.current.delete(kind) && holds.current.size === 0) run();
  }

  useEffect(() => {
    run();
    const t = timer.current;
    return () => clearTimeout(t.handle);
    // Started once per toast; `run` only touches refs.
  }, []);

  return (
    <div
      className="nt-weight-toast"
      data-nt-weight-toast
      data-dismissible="false"
      onPointerEnter={() => hold("pointer")}
      onPointerLeave={() => release("pointer")}
      onFocus={() => hold("focus")}
      onBlur={() => release("focus")}
    >
      <p>
        {`Peso guardado: ${kg} kg · `}
        <button type="button" data-dismissible="false" onClick={onUndo}>
          Deshacer
        </button>
      </p>
    </div>
  );
}
