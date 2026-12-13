import assert from "node:assert/strict";
import { test } from "node:test";
import {
  formatKg,
  goalDirection,
  goalGap,
  goalReached,
  inferDirection,
  inheritedNote,
  isTenths,
  latestRow,
  latestWeight,
  toTenths,
  validateGoal
} from "../../src/lib/weight-goal";

const row = (year: number, month: number, goal_kg: number, direction: "gain" | "lose" = "lose") => ({ year, month, goal_kg, direction });
const messages = (input: Parameters<typeof validateGoal>[0]) => validateGoal(input).map((r) => `${r.field}: ${r.message}`);
const LOSE = "Para disminuir, tu meta debe ser menor que tu peso actual (74.5 kg).";
const GAIN = "Para aumentar, tu meta debe ser mayor que tu peso actual (74.5 kg).";

test("metric-dials-goal/REQ-3 toTenths rounds half up without float drift", () => {
  assert.equal(toTenths(74.45), 745);
  assert.equal(toTenths(70.04), 700);
  assert.equal(toTenths(70.05), 701);
});

test("metric-dials-goal/REQ-3 isTenths accepts one decimal only", () => {
  assert.equal(isTenths(70.5), true);
  assert.equal(isTenths(70), true);
  assert.equal(isTenths(70.55), false);
});

test("metric-dials-goal/REQ-6 latestWeight skips days logged without a weight", () => {
  const logs = [
    { date: "2026-11-03", weight_kg: 72.0 },
    { date: "2026-11-10", weight_kg: null },
    { date: "2026-11-11" }
  ];
  assert.equal(latestWeight(logs), 72.0);
  assert.equal(latestWeight([{ date: "2026-11-10" }]), null);
  assert.equal(latestWeight([]), null);
});

test("metric-dials-goal/REQ-12 latestRow is the greatest (year, month), not the last inserted", () => {
  const nov = row(2026, 11, 70);
  const oct = row(2026, 10, 75);
  assert.equal(latestRow([nov, oct]), nov);
  assert.equal(latestRow([row(2025, 12, 1), oct]), oct);
  assert.equal(latestRow([]), null);
});

test("metric-dials-goal/REQ-6 REQ-7 inferDirection", () => {
  assert.equal(inferDirection(70, 74.5), "lose");
  assert.equal(inferDirection(80, 74.5), "gain");
  assert.equal(inferDirection(74.5, 74.5), "gain");
  assert.equal(inferDirection(70, null), "gain");
  assert.equal(inferDirection(74.4, 74.45), "lose");
});

test("metric-dials-goal/REQ-5 REQ-7 goalDirection", () => {
  assert.equal(goalDirection(70, row(2026, 11, 70, "lose"), 74.5), "lose");
  assert.equal(goalDirection(80, row(2026, 11, 70, "lose"), 74.5), "gain");
  assert.equal(goalDirection(70, null, 74.5), "lose");
  assert.equal(goalDirection(70, null, 69), "gain");
  assert.equal(goalDirection(null, row(2026, 11, 70, "lose"), 74.5), null);
  assert.equal(goalDirection(null, null, 74.5), null);
});

test("metric-dials-goal/REQ-3 validateGoal with a weight of 74.5", () => {
  const w = 74.5;
  assert.deepEqual(messages({ direction: "lose", goal: 74.4, weight: w }), []);
  assert.deepEqual(messages({ direction: "lose", goal: 74.5, weight: w }), [`goal: ${LOSE}`]);
  assert.deepEqual(messages({ direction: "lose", goal: 74.6, weight: w }), [`goal: ${LOSE}`]);
  assert.deepEqual(messages({ direction: "gain", goal: 74.6, weight: w }), []);
  assert.deepEqual(messages({ direction: "gain", goal: 74.5, weight: w }), [`goal: ${GAIN}`]);
  assert.deepEqual(messages({ direction: "gain", goal: 29.9, weight: w }), ["goal: La meta debe estar entre 30 y 150 kg."]);
  assert.deepEqual(messages({ direction: "gain", goal: 150.1, weight: w }), ["goal: La meta debe estar entre 30 y 150 kg."]);
  assert.deepEqual(messages({ direction: "lose", goal: 70.55, weight: w }), ["goal: Usa un solo decimal, por ejemplo 70.5."]);
  assert.deepEqual(messages({ direction: "lose", goal: "70.55", weight: w }), ["goal: Usa un solo decimal, por ejemplo 70.5."]);
  assert.deepEqual(messages({ direction: "lose", goal: "70.5", weight: w }), []);
});

test("metric-dials-goal/REQ-3 a stored weight of 74.45 reads 74.5", () => {
  assert.deepEqual(messages({ direction: "lose", goal: 74.5, weight: 74.45 }), [`goal: ${LOSE}`]);
  assert.deepEqual(messages({ direction: "lose", goal: 74.4, weight: 74.45 }), []);
});

test("metric-dials-goal/REQ-3 with no weight any goal in range saves", () => {
  assert.deepEqual(messages({ direction: "gain", goal: 40, weight: null }), []);
  assert.deepEqual(messages({ direction: "gain", goal: 30, weight: null }), []);
  assert.deepEqual(messages({ direction: "lose", goal: 150, weight: null }), []);
});

test("metric-dials-goal/REQ-2 REQ-11 missing choice and number, choice first", () => {
  assert.deepEqual(messages({ direction: null, goal: "", weight: 74.5 }), [
    "direction: Elige si quieres aumentar o disminuir de peso.",
    "goal: Escribe tu meta en kilogramos."
  ]);
  assert.deepEqual(messages({ direction: "lose", goal: null, weight: null }), ["goal: Escribe tu meta en kilogramos."]);
  assert.deepEqual(messages({ direction: null, goal: 70, weight: null }), ["direction: Elige si quieres aumentar o disminuir de peso."]);
});

test("metric-dials-goal/REQ-4 inheritedNote", () => {
  assert.equal(inheritedNote(row(2026, 10, 70), 70, { year: 2026, month: 12 }), "heredada de octubre");
  assert.equal(inheritedNote(row(2025, 10, 70), 70, { year: 2026, month: 11 }), "heredada de octubre de 2025");
  assert.equal(inheritedNote(row(2026, 11, 70), 70, { year: 2026, month: 11 }), null);
  assert.equal(inheritedNote(row(2026, 10, 70), 66, { year: 2026, month: 12 }), null);
  assert.equal(inheritedNote(row(2026, 10, 70), null, { year: 2026, month: 12 }), null);
  assert.equal(inheritedNote(null, 70, { year: 2026, month: 12 }), null);
});

test("metric-dials-goal/REQ-1 formatKg shows one decimal with a period", () => {
  assert.equal(formatKg(74.45), "74.5");
  assert.equal(formatKg(72), "72.0");
});

test("metric-dials-peso/REQ-24 REQ-26 goalReached compares in tenths by direction: lose at or below, gain at or above", () => {
  for (const [weight, want] of [[70.0, true], [68.0, true], [70.04, true], [70.06, false]] as const) {
    assert.equal(goalReached(weight, 70, "lose"), want, `lose 70 with ${weight}`);
  }
  for (const [weight, want] of [[80.0, true], [81.0, true], [79.9, false]] as const) {
    assert.equal(goalReached(weight, 80, "gain"), want, `gain 80 with ${weight}`);
  }
});

test("metric-dials-peso/REQ-24 REQ-26 nothing is reached without a weight, a goal or a direction", () => {
  assert.equal(goalReached(null, 70, "lose"), false);
  assert.equal(goalReached(70, null, "lose"), false);
  assert.equal(goalReached(70, 70, null), false);
});

test("metric-dials-peso/REQ-24 REQ-26 goalGap is the distance in tenths with no floating-point artifacts", () => {
  for (const [weight, goal, want] of [[74.5, 70, 4.5], [80.0, 70, 10], [75.0, 70.5, 4.5], [79.9, 80, 0.1], [70.06, 70, 0.1], [71.3, 70.1, 1.2], [30.0, 149.9, 119.9]] as const) {
    assert.equal(goalGap(weight, goal), want, `${weight} to ${goal}`);
  }
});
