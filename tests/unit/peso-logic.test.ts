import assert from "node:assert/strict";
import { test } from "node:test";
import { createGesture, createHold, createWeightQueue, goalMark, needleAt, pesoLimits, pesoLine, restingValue, savesNothing } from "@/components/nutrio/peso-logic";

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

// ---- Save timing (Batch B) ----

function gesture(saved: number | null = 71) {
  const commits: number[] = [];
  const g = createGesture({ commit: (v) => commits.push(v), saved: () => saved });
  return { g, commits };
}

test("metric-dials-peso/REQ-9 steps at 0, 500 and 1,000 ms commit once, 600 ms after the last", (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const { g, commits } = gesture();
  g.step(71.1);
  advance(t, 500);
  g.step(71.2);
  advance(t, 500);
  g.step(71.3);
  advance(t, 590);
  assert.deepEqual(commits, []);
  advance(t, 10);
  assert.deepEqual(commits, [71.3]);
});

test("metric-dials-peso/REQ-9 a pointer release commits nothing until the dial settles", (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const { g, commits } = gesture();
  g.release(73.4);
  advance(t, 2000);
  assert.deepEqual(commits, []);
  g.settle(73.4);
  assert.deepEqual(commits, [73.4]);
  advance(t, 2000);
  assert.deepEqual(commits, [73.4]);
});

test("metric-dials-peso/REQ-9 flush sends a step inside the pause at once, and the release target during a coast", (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const pause = gesture();
  pause.g.step(71.2);
  pause.g.flush();
  assert.deepEqual(pause.commits, [71.2]);
  advance(t, 1000);
  assert.deepEqual(pause.commits, [71.2]);
  const coast = gesture();
  coast.g.release(73.4);
  coast.g.flush();
  assert.deepEqual(coast.commits, [73.4]);
  coast.g.flush();
  assert.deepEqual(coast.commits, [73.4]);
});

test("metric-dials-peso/REQ-9 a gesture that ends at the saved weight commits nothing", (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const back = gesture(71);
  back.g.step(71.1);
  back.g.step(71.0);
  advance(t, 700);
  assert.deepEqual(back.commits, []);
  assert.equal(back.g.active, false);
  const coast = gesture(71);
  coast.g.release(71.0);
  coast.g.settle(71.0);
  assert.deepEqual(coast.commits, []);
  const click = gesture(null);
  click.g.release(50, false);
  click.g.settle(50);
  assert.deepEqual(click.commits, []);
  const first = gesture(null);
  first.g.release(50);
  first.g.settle(50);
  assert.deepEqual(first.commits, [50]);
});

test("metric-dials-peso/REQ-5 the gesture is active from the first step or release until the commit", (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const { g } = gesture();
  assert.equal(g.active, false);
  g.step(71.1);
  assert.equal(g.active, true);
  advance(t, 600);
  assert.equal(g.active, false);
  g.release(72);
  assert.equal(g.active, true);
  g.settle(72);
  assert.equal(g.active, false);
  // limits stay frozen for W 80, Disminuir 70 while the drag to 68 is active, then follow the saved weight
  const frozen = pesoLimits(80, 70, "lose");
  assert.deepEqual([frozen.min, frozen.max], [65, 85]);
  const after = pesoLimits(68, 70, "lose");
  assert.deepEqual([after.min, after.max], [63, 73]);
});

type Deferred = { kg: number; resolve: (replaced: number | null) => void; reject: () => void };

function queue(initial: number | null = 71, today = "2026-11-23") {
  const sent: Deferred[] = [];
  const restores: { today: string; weight_kg: number | null }[] = [];
  const errors: string[] = [];
  const announced: (number | null)[] = [];
  let restoreResult: "ok" | "fail" = "ok";
  const q = createWeightQueue({
    initial,
    today: () => today,
    save: (kg) =>
      new Promise<{ replaced_weight_kg: number | null }>((resolve, reject) => {
        sent.push({ kg, resolve: (replaced) => resolve({ replaced_weight_kg: replaced }), reject: () => reject(new Error("boom")) });
      }),
    restore: async (body) => {
      restores.push(body);
      if (restoreResult === "fail") throw new Error("boom");
    },
    onError: (kind) => errors.push(kind),
    onAnnounce: (kg) => announced.push(kg),
  });
  return { q, sent, restores, errors, announced, failRestore: () => (restoreResult = "fail") };
}

const settled = () => new Promise<void>((resolve) => setImmediate(resolve));

test("metric-dials-peso/REQ-17 one request in flight, three gestures during it give two requests", async () => {
  const { q, sent } = queue();
  q.submit(71.5);
  q.submit(72);
  q.submit(72.5);
  assert.equal(sent.length, 1);
  assert.equal(q.state.dial, 72.5);
  sent[0].resolve(71);
  await settled();
  assert.deepEqual(sent.map((s) => s.kg), [71.5, 72.5]);
});

test("metric-dials-peso/REQ-17 both saves succeed: the dial stays on the latest throughout", async () => {
  const { q, sent, errors } = queue();
  q.submit(71.5);
  q.submit(72);
  sent[0].resolve(71);
  await settled();
  assert.equal(q.state.dial, 72);
  assert.equal(q.state.confirmed, 71.5);
  sent[1].resolve(71.5);
  await settled();
  assert.deepEqual([q.state.dial, q.state.confirmed, errors], [72, 72, []]);
});

test("metric-dials-peso/REQ-17 REQ-12 the first fails and the second succeeds: the dial keeps 72.0 and the error shows", async () => {
  const { q, sent, errors } = queue();
  q.submit(71.5);
  q.submit(72);
  sent[0].reject();
  await settled();
  assert.deepEqual(errors, ["save"]);
  assert.equal(q.state.dial, 72);
  sent[1].resolve(71);
  await settled();
  assert.deepEqual([q.state.dial, q.state.confirmed], [72, 72]);
});

test("metric-dials-peso/REQ-17 the first succeeds and the second fails: the dial returns to 71.5", async () => {
  const { q, sent, errors } = queue();
  q.submit(71.5);
  q.submit(72);
  sent[0].resolve(71);
  await settled();
  sent[1].reject();
  await settled();
  assert.deepEqual([q.state.dial, q.state.confirmed, errors], [71.5, 71.5, ["save"]]);
});

test("metric-dials-peso/REQ-17 REQ-12 both fail: the dial returns to 71.0", async () => {
  const { q, sent, errors } = queue();
  q.submit(71.5);
  q.submit(72);
  sent[0].reject();
  await settled();
  sent[1].reject();
  await settled();
  assert.deepEqual([q.state.dial, q.state.confirmed, errors], [71, 71, ["save", "save"]]);
});

test("metric-dials-peso/REQ-11 Deshacer is offered after a success with nothing pending, and closes on a newer save", async () => {
  const { q, sent } = queue();
  q.submit(71.5);
  assert.equal(q.state.undo, false);
  sent[0].resolve(71);
  await settled();
  assert.equal(q.state.undo, true);
  q.submit(72);
  assert.equal(q.state.undo, false);
  q.submit(72.5);
  sent[1].resolve(71.5);
  await settled();
  assert.equal(q.state.undo, false);
  sent[2].resolve(72);
  await settled();
  assert.equal(q.state.undo, true);
});

test("metric-dials-peso/REQ-11 the undo body carries the weight the latest success replaced", async () => {
  const cases: { initial: number | null; saves: [number, number | null][]; expected: number | null }[] = [
    { initial: 71, saves: [[71.5, 71]], expected: 71 },
    { initial: 71, saves: [[71.5, 71], [71.2, 71.5]], expected: 71.5 },
    { initial: null, saves: [[71.5, null]], expected: null },
    { initial: 28.04, saves: [[71.5, 28.04]], expected: 28.04 },
  ];
  for (const { initial, saves, expected } of cases) {
    const { q, sent, restores } = queue(initial);
    for (const [kg, replaced] of saves) {
      q.submit(kg);
      sent[sent.length - 1].resolve(replaced);
      await settled();
    }
    await q.undo();
    assert.deepEqual(restores, [{ today: "2026-11-23", weight_kg: expected }]);
  }
  // overlapping 71.5 / 72.0 over 71.0: the latest success replaced 71.5
  const { q, sent, restores } = queue(71);
  q.submit(71.5);
  q.submit(72);
  sent[0].resolve(71);
  await settled();
  sent[1].resolve(71.5);
  await settled();
  await q.undo();
  assert.deepEqual(restores, [{ today: "2026-11-23", weight_kg: 71.5 }]);
});

test("metric-dials-peso/REQ-11 REQ-21 a successful undo sets the dial, closes the offer and asks for the announcement", async () => {
  const { q, sent, announced, errors } = queue(71);
  q.submit(71.5);
  sent[0].resolve(71);
  await settled();
  await q.undo();
  assert.deepEqual([q.state.dial, q.state.confirmed, q.state.undo, announced, errors], [71, 71, false, [71], []]);
});

test("metric-dials-peso/REQ-16 a failed undo keeps the saved value, shows the undo error and offers no Deshacer", async () => {
  const { q, sent, errors, announced, failRestore } = queue(71);
  q.submit(71.5);
  sent[0].resolve(71);
  await settled();
  failRestore();
  await q.undo();
  assert.deepEqual([q.state.dial, q.state.confirmed, q.state.undo, errors, announced], [71.5, 71.5, false, ["undo"], []]);
});

test("metric-dials-peso/REQ-18 after a rejected undo, adopt takes the stored weight only while idle", async () => {
  const { q, sent, failRestore } = queue(71);
  q.submit(71.5);
  sent[0].resolve(71);
  await settled();
  failRestore();
  await q.undo();
  q.adopt(72);
  assert.deepEqual([q.state.dial, q.state.confirmed], [72, 72]);
  q.submit(72.5);
  q.adopt(73);
  assert.deepEqual([q.state.dial, q.state.confirmed], [72.5, 72]);
  sent[1].resolve(72);
  await settled();
  q.submit(74);
  sent[2].resolve(72.5);
  await settled();
  assert.deepEqual([q.state.dial, q.state.confirmed], [74, 74]);
});

test("metric-dials-peso/REQ-24 the line states the goal and the distance, dropping a trailing .0", () => {
  for (const [weight, goal, direction, parts] of [
    [74.5, 70, "lose", ["Meta 70 kg", "faltan 4.5 kg"]],
    [80.0, 70, "lose", ["Meta 70 kg", "faltan 10 kg"]],
    [75.0, 70.5, "lose", ["Meta 70.5 kg", "faltan 4.5 kg"]],
    [79.9, 80, "gain", ["Meta 80 kg", "faltan 0.1 kg"]],
    [70.06, 70, "lose", ["Meta 70 kg", "faltan 0.1 kg"]],
  ] as const) {
    assert.deepEqual(pesoLine(weight, goal, direction), { parts, link: null }, `${direction} ${goal} with ${weight}`);
  }
});

test("metric-dials-peso/REQ-24 a goal with no weight yet shows the goal alone", () => {
  assert.deepEqual(pesoLine(null, 70, "lose"), { parts: ["Meta 70 kg"], link: null });
});

test("metric-dials-peso/REQ-24 a reached goal reads 'Meta alcanzada' and offers a new one", () => {
  for (const [weight, goal, direction] of [[70.0, 70, "lose"], [68.0, 70, "lose"], [70.04, 70, "lose"], [80.0, 80, "gain"], [81.0, 80, "gain"]] as const) {
    assert.deepEqual(pesoLine(weight, goal, direction), { parts: ["Meta alcanzada"], link: "Fijar nueva meta" }, `${direction} ${goal} with ${weight}`);
  }
});

test("metric-dials-peso/REQ-24 with no goal the line is the 'Sin meta' link alone", () => {
  assert.deepEqual(pesoLine(74.5, null, null), { parts: [], link: "Sin meta" });
  assert.deepEqual(pesoLine(null, null, null), { parts: [], link: "Sin meta" });
});

test("metric-dials-peso/REQ-15 the longest line keeps both parts whole", () => {
  assert.deepEqual(pesoLine(30.0, 149.9, "gain").parts, ["Meta 149.9 kg", "faltan 119.9 kg"]);
});

test("metric-dials-peso/REQ-23 the goal is marked inside the scale, its ends included, and nowhere else", () => {
  const mark = (weight: number, goal: number | null) => goalMark(goal, pesoLimits(weight, goal, goal === null ? null : "lose"));
  assert.equal(mark(74.5, 70), 70); // 65 to 79.5
  assert.equal(mark(65, 70), 70); // at the end of 60 to 70
  assert.equal(mark(60, 70), null); // 55 to 65
  assert.equal(mark(74.5, null), null);
});
