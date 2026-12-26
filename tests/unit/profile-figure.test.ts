import assert from "node:assert/strict";
import { test } from "node:test";
import { bodyOf, dialWindow, slices, type Body } from "@/components/profile/figure-geometry";
import { draftOf, type ProfileData } from "@/lib/profile";

// specs/profile US2: what the figure draws and what the weight dials show, without a canvas.

const BODY: Body = { height_cm: 174, chest_cm: 104, waist_cm: 92, arm_cm: 33, thigh_cm: 57 };
const band = (body: Body, key: string) => slices(body).find((slice) => slice.band === key)!;

const saved: ProfileData = {
  name: "Rafael", email: "r@local.test", avatar: null, activity_goal_days: 4, birth_date: null, height_cm: null, notes: null,
  weight: null, goal: null, goalRow: null,
  records: { chest_cm: [{ date: "2026-11-10", value: 104 }], waist_cm: [], arm_cm: [], thigh_cm: [] }
};

test("profile/REQ-18 each circumference is what its slice measures", () => {
  for (const key of ["chest_cm", "waist_cm", "arm_cm", "thigh_cm"] as const) {
    const { halfWidth: a, halfDepth: b } = band(BODY, key);
    const around = 2 * Math.PI * Math.sqrt((a * a + b * b) / 2) * BODY.height_cm;
    assert.ok(Math.abs(around - BODY[key]) < BODY[key] * 0.005, `${key}: ${around.toFixed(1)}`);
  }
});

test("profile/REQ-18 a larger waist is wider, and leaves the chest, arm and thigh bands alone", () => {
  const wide = { ...BODY, waist_cm: 110 };
  assert.ok(band(wide, "waist_cm").halfWidth > band(BODY, "waist_cm").halfWidth * 1.15);
  for (const key of ["chest_cm", "arm_cm", "thigh_cm"]) assert.equal(band(wide, key).halfWidth, band(BODY, key).halfWidth, key);
});

test("profile/REQ-18 every value inside the limits draws finite, positive slices from the feet to the head", () => {
  for (const body of [{ height_cm: 120, chest_cm: 160, waist_cm: 160, arm_cm: 60, thigh_cm: 100 }, { height_cm: 220, chest_cm: 60, waist_cm: 50, arm_cm: 15, thigh_cm: 30 }]) {
    const all = slices(body);
    assert.ok(all.every((slice) => slice.halfWidth > 0 && slice.halfDepth > 0 && Number.isFinite(slice.x + slice.z + slice.t)));
    assert.ok(all[0].t < 0.01 && all[all.length - 1].t > 0.98);
  }
});

test("profile/REQ-18 a value being typed is drawn; an empty or impossible one draws the saved value, or the start value", () => {
  const draft = draftOf(saved);
  assert.deepEqual(bodyOf(draft, saved), { drawn: { height_cm: 165, chest_cm: 104, waist_cm: 85, arm_cm: 30, thigh_cm: 55 }, measured: { chest_cm: 104, waist_cm: null, arm_cm: null, thigh_cm: null } });
  const typing = bodyOf({ ...draft, waist_cm: "92,5", chest_cm: "1", arm_cm: "abc" }, saved);
  assert.deepEqual([typing.drawn.waist_cm, typing.measured.waist_cm], [92.5, 92.5]);
  assert.deepEqual([typing.drawn.chest_cm, typing.measured.chest_cm], [104, 104]);
  assert.deepEqual([typing.drawn.arm_cm, typing.measured.arm_cm], [30, null]);
});

test("profile/REQ-20 the dial's window holds both weights when they are near, stays put, and moves at its ends", () => {
  const lo = dialWindow(82, 76);
  assert.ok(lo < 76 && lo + 30 > 82);
  assert.equal(dialWindow(81.4, 76, lo), lo);
  assert.equal(dialWindow(90, 76, lo), lo);
  const moved = dialWindow(lo + 30, 76, lo);
  assert.ok(moved > lo && moved + 30 > lo + 30);
  // Far apart, the window follows the dial's own value.
  const far = dialWindow(120, 70);
  assert.ok(far < 120 && far + 30 > 120);
  assert.deepEqual([dialWindow(30, null), dialWindow(150, null)], [30, 120]);
});
