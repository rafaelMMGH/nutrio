// Pure rules of the Peso dial (specs/metric-dials-peso). No React, so the unit tests import it directly.
// Weights are compared in integer tenths of a kilo (toTenths) so every notch is a tenth and no float noise creeps in.

import { type Direction, GOAL_MAX, GOAL_MIN, goalGap, goalReached, toTenths } from "@/lib/weight-goal";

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

/**
 * REQ-24: the line under the dial, as the parts that must not break and the link after them. Numbers drop a trailing
 * ".0"; `weight` is the saved one.
 */
export function pesoLine(weight: number | null, goal: number | null, direction: Direction | null) {
  if (goal === null) return { parts: [] as string[], link: "Sin meta" };
  if (goalReached(weight, goal, direction)) return { parts: ["Meta alcanzada"], link: "Fijar nueva meta" };
  const parts = [`Meta ${toTenths(goal) / 10} kg`];
  if (weight !== null) parts.push(`faltan ${goalGap(weight, goal)} kg`);
  return { parts, link: null };
}

/** REQ-23: the goal when it lies on the visible scale, ends included; else no mark. */
export function goalMark(goal: number | null, { min, max }: PesoLimits) {
  if (goal === null) return null;
  const g = toTenths(goal);
  return g >= toTenths(min) && g <= toTenths(max) ? goal : null;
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

/** Quiet time after the last key, wheel or button step before the weight is saved (REQ-9). */
const SAVE_PAUSE = 600;

/**
 * REQ-9: groups what the user does into one save. Steps (keys, wheel, - / +) save SAVE_PAUSE ms after the last one;
 * a pointer release waits for the dial to settle (it may coast first). `active` is true from the first step or
 * release until the commit, so the tile keeps the limits frozen (REQ-5). `saved` is the last confirmed weight.
 */
export function createGesture({ commit, saved }: { commit: (kg: number) => void; saved: () => number | null }) {
  let timer: ReturnType<typeof setTimeout> | undefined;
  let pending: number | null = null;
  let moved = false;

  function finish(kg: number) {
    clearTimeout(timer);
    const nothing = savesNothing({ moved, end: kg, saved: saved() });
    pending = null;
    moved = false;
    if (!nothing) commit(kg);
  }

  return {
    get active() {
      return pending !== null;
    },
    step(kg: number) {
      pending = kg;
      moved = true;
      clearTimeout(timer);
      timer = setTimeout(() => finish(kg), SAVE_PAUSE);
    },
    /** `moved` is false for a press that never turned the dial. */
    release(target: number, didMove = true) {
      pending = target;
      moved = didMove;
    },
    settle(kg: number) {
      finish(kg);
    },
    flush() {
      if (pending !== null) finish(pending);
    },
  };
}

type WeightState = { dial: number | null; confirmed: number | null; undo: boolean };

/**
 * REQ-11, REQ-12, REQ-16, REQ-17, REQ-18: one request in flight; a newer value replaces the one waiting (the latest
 * wins). `dial` is what the dial shows, `confirmed` the last weight the server accepted. Deshacer is offered only
 * after a success with nothing waiting, and sends the weight that success replaced.
 */
export function createWeightQueue(options: {
  initial: number | null;
  today: () => string;
  save: (kg: number) => Promise<{ replaced_weight_kg: number | null }>;
  restore: (body: { today: string; weight_kg: number | null }) => Promise<void>;
  onChange?: (state: WeightState) => void;
  onError: (kind: "save" | "undo") => void;
  onAnnounce: (kg: number | null) => void;
}) {
  const { save, restore, onChange, onError, onAnnounce } = options;
  const state: WeightState = { dial: options.initial, confirmed: options.initial, undo: false };
  let replaced: number | null = null;
  let waiting: number | null = null;
  let busy = false;

  const update = (next: Partial<WeightState>) => {
    Object.assign(state, next);
    onChange?.({ ...state });
  };

  // After any request: send the newer value if there is one, else settle the dial on the confirmed weight.
  function next(success: boolean) {
    busy = false;
    if (waiting !== null) {
      const kg = waiting;
      waiting = null;
      void send(kg);
    } else update({ dial: state.confirmed, undo: success });
  }

  async function send(kg: number) {
    busy = true;
    update({ undo: false });
    try {
      replaced = (await save(kg)).replaced_weight_kg;
      state.confirmed = kg;
      next(true);
    } catch {
      onError("save");
      next(false);
    }
  }

  return {
    get state() {
      return state;
    },
    submit(kg: number) {
      update({ dial: kg, undo: false });
      if (busy) waiting = kg;
      else void send(kg);
    },
    async undo() {
      if (!state.undo) return;
      const weight = replaced;
      busy = true;
      update({ undo: false });
      try {
        await restore({ today: options.today(), weight_kg: weight });
        state.confirmed = weight;
        next(false);
        onAnnounce(weight);
      } catch {
        onError("undo");
        next(false);
      }
    },
    /** A refresh brought the stored weight (another tab saved): follow it while nothing of mine is pending. */
    adopt(kg: number | null) {
      if (!busy && waiting === null) update({ dial: kg, confirmed: kg });
    },
  };
}
