// Pure rules of the Peso dial (specs/metric-dials-peso). No React, so the unit tests import it directly.
// Weights are compared in integer tenths of a kilo (toTenths) so every notch is a tenth and no float noise creeps in.

import { type Direction, GOAL_MAX, GOAL_MIN, toTenths } from "@/lib/weight-goal";

export type PesoLimits = { min: number; max: number };

/** Narrowest scale the dial may have, in tenths (REQ-4). */
const MIN_SPAN = 50;
/** Where the needle rests before the first weight, in tenths (REQ-3). */
const RESTING = 500;

/** REQ-4: the table, then clamped to 30-150, then widened to 5 kg at the nearest end. */
export function pesoLimits(weight: number | null, goal: number | null, direction: Direction | null): PesoLimits {
  const lo = GOAL_MIN * 10;
  const hi = GOAL_MAX * 10;
  const w = weight === null ? null : toTenths(weight);
  const g = goal === null || direction === null ? null : toTenths(goal);
  let min = lo;
  let max = hi;
  if (w !== null) {
    min = w - MIN_SPAN;
    max = w + MIN_SPAN;
  }
  if (g !== null && direction === "gain") max = Math.max(g, w ?? g) + MIN_SPAN;
  if (g !== null && direction === "lose") min = Math.min(g, w ?? g) - MIN_SPAN;
  min = Math.max(lo, Math.min(hi, min));
  max = Math.max(lo, Math.min(hi, max));
  if (max - min < MIN_SPAN) {
    if (min <= lo) max = lo + MIN_SPAN;
    else {
      min = hi - MIN_SPAN;
      max = hi;
    }
  }
  return { min: min / 10, max: max / 10 };
}

/** The value the dial shows (and the first turn starts from) with no weight yet: 50, moved inside the limits. */
export function restingValue({ min, max }: PesoLimits) {
  return Math.max(min, Math.min(max, RESTING / 10));
}

/** Where the needle sits: the weight clamped to the limits (REQ-6), or the resting value before the first weight. */
export function needleAt(weight: number | null, limits: PesoLimits) {
  return weight === null ? restingValue(limits) : Math.max(limits.min, Math.min(limits.max, weight));
}

/** REQ-9: a gesture that ends where it began saves nothing. With no weight yet, any move saves its end (even 50.0). */
export function savesNothing({ moved, end, saved }: { moved: boolean; end: number; saved: number | null }) {
  return !moved || (saved !== null && toTenths(end) === toTenths(saved));
}

/** REQ-8: a held button steps at once, again after 400 ms, then every 100 ms, until `step` reports it cannot move. */
export function createHold(step: () => boolean) {
  let handle: ReturnType<typeof setTimeout> | undefined;
  function stop() {
    clearTimeout(handle);
    handle = undefined;
  }
  function next(delay: number) {
    handle = setTimeout(() => {
      if (step()) next(100);
      else stop();
    }, delay);
  }
  function start() {
    stop();
    if (step()) next(400);
  }
  return { start, stop };
}
