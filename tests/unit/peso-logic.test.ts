import assert from "node:assert/strict";
import { test } from "node:test";
import { createHold, needleAt, pesoLimits, restingValue, savesNothing } from "@/components/nutrio/peso-logic";

// mock.timers sets the clock to the end of a tick before it runs the timers, so a timer scheduled by a timer would
// start from the wrong time on one big tick; advance in small steps instead.
function advance(t: { mock: { timers: { tick: (ms: number) => void } } }, ms: number) {
  for (let elapsed = 0; elapsed < ms; elapsed += 10) t.mock.timers.tick(10);
}

const limits = (weight: number | null, goal: number | null, direction: "gain" | "lose" | null) => {
  const { min, max } = pesoLimits(weight, goal, direction);
  return [min, max];
};

test("metric-dials-peso/REQ-4 limits without a weight", () => {
  assert.deepEqual(limits(null, null, null), [30, 150]);
  assert.deepEqual(limits(null, 70, "gain"), [30, 75]);
  assert.deepEqual(limits(null, 148, "gain"), [30, 150]);
  assert.deepEqual(limits(null, 70, "lose"), [65, 150]);
  assert.deepEqual(limits(null, 32, "lose"), [30, 150]);
});

test("metric-dials-peso/REQ-4 limits with a weight and no goal", () => {
  assert.deepEqual(limits(74.5, null, null), [69.5, 79.5]);
  assert.deepEqual(limits(32, null, null), [30, 37]);
  assert.deepEqual(limits(148, null, null), [143, 150]);
  assert.deepEqual(limits(30, null, null), [30, 35]);
});

test("metric-dials-peso/REQ-4 limits follow the goal and its direction, also once passed", () => {
  assert.deepEqual(limits(74.5, 80, "gain"), [69.5, 85]);
  assert.deepEqual(limits(82, 80, "gain"), [77, 87]);
  assert.deepEqual(limits(80, 70, "lose"), [65, 85]);
  assert.deepEqual(limits(68, 70, "lose"), [63, 73]);
  assert.deepEqual(limits(33, 32, "lose"), [30, 38]);
});

test("metric-dials-peso/REQ-4 a result under 5 kg widens at the nearest end", () => {
  assert.deepEqual(limits(25, null, null), [30, 35]);
  assert.deepEqual(limits(27, null, null), [30, 35]);
  assert.deepEqual(limits(25, 70, "gain"), [30, 75]);
  assert.deepEqual(limits(155, null, null), [145, 150]);
  assert.deepEqual(limits(160, null, null), [145, 150]);
});

test("metric-dials-peso/REQ-4 limits are computed in tenths", () => {
  assert.deepEqual(limits(74.45, null, null), [69.5, 79.5]);
});

test("metric-dials-peso/REQ-6 a stored weight outside 30-150 rests at the nearest end", () => {
  const cases: [number, number | null, "gain" | "lose" | null, number[], number][] = [
    [28.0, null, null, [30, 35], 30],
    [25.0, 70, "gain", [30, 75], 30],
    [160.5, null, null, [145, 150], 150],
  ];
  for (const [weight, goal, direction, expected, needle] of cases) {
    const found = pesoLimits(weight, goal, direction);
    assert.deepEqual([found.min, found.max], expected);
    assert.equal(needleAt(weight, found), needle);
  }
  assert.equal(needleAt(71, pesoLimits(71, null, null)), 71);
});

test("metric-dials-peso/REQ-3 the needle rests at 50, moved inside the limits", () => {
  assert.equal(restingValue(pesoLimits(null, null, null)), 50);
  assert.equal(restingValue(pesoLimits(null, 70, "lose")), 65);
  assert.equal(restingValue(pesoLimits(null, 40, "gain")), 45);
  assert.equal(needleAt(null, pesoLimits(null, 70, "lose")), 65);
});

test("metric-dials-peso/REQ-9 a gesture that changes nothing saves nothing", () => {
  assert.equal(savesNothing({ moved: false, end: 71, saved: 71 }), true);
  assert.equal(savesNothing({ moved: true, end: 71.0, saved: 71.0 }), true);
  assert.equal(savesNothing({ moved: true, end: 70.0, saved: 70.04 }), true);
  assert.equal(savesNothing({ moved: true, end: 71.5, saved: 71.0 }), false);
  assert.equal(savesNothing({ moved: true, end: 50.0, saved: null }), false);
  assert.equal(savesNothing({ moved: true, end: 30.0, saved: 28.0 }), false);
});

test("metric-dials-peso/REQ-8 a held button steps at 0, 400 ms and then every 100 ms", (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  for (const sign of [-1, 1]) {
    let value = 71;
    const hold = createHold(() => {
      value += sign * 0.1;
      return true;
    });
    hold.start();
    advance(t, 1050);
    hold.stop();
    advance(t, 1000);
    assert.equal(Math.round((value - 71) * 10), sign * 8);
  }
});

test("metric-dials-peso/REQ-8 a hold stops at the limit", (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  let steps = 0;
  const hold = createHold(() => {
    steps += 1;
    return steps < 3;
  });
  hold.start();
  advance(t, 5000);
  assert.equal(steps, 3);
  hold.stop();
});
