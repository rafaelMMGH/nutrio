import assert from "node:assert/strict";
import { test } from "node:test";
import { ageOn, changesOf, draftOf, LIMITS, parseNumber, recordLine, stepValue, validateProfile, type Changes, type Draft, type ProfileData, firstToMeasure, keyStep, settle } from "@/lib/profile";

// specs/profile: the rules the form and the route share.

const TODAY = "2026-12-15";
const saved = (over: Partial<ProfileData> = {}): ProfileData => ({
  name: "Rafael", email: "demo@example.com", avatar: null, activity_goal_days: 4, birth_date: null, notes: null, height_cm: 174,
  weight: { kg: 82, date: "2026-12-12" }, goal: { kg: 76, direction: "lose" }, goalRow: { year: 2026, month: 12, goal_kg: 76, direction: "lose" },
  records: { chest_cm: [], waist_cm: [{ date: "2026-11-10", value: 92 }], arm_cm: [], thigh_cm: [] },
  ...over
});
const edit = (data: ProfileData, over: Partial<Draft>) => changesOf(data, { ...draftOf(data), ...over });
const refusals = (changes: Changes, weight: number | null = 82) => validateProfile(changes, { weight, today: TODAY }).map((item) => `${item.field}: ${item.message}`);

test("profile/REQ-2 the age changes on the birthday, not before", () => {
  assert.equal(ageOn("1992-03-14", TODAY), 34);
  assert.equal(ageOn("1992-03-14", "2027-03-13"), 34);
  assert.equal(ageOn("1992-03-14", "2027-03-14"), 35);
  assert.equal(ageOn("2026-12-15", TODAY), 0);
});

test("profile/REQ-5 a comma is a decimal point, and text that is not a number is not a value", () => {
  assert.equal(parseNumber("92,5"), 92.5);
  assert.equal(parseNumber(" 92.5 "), 92.5);
  assert.equal(parseNumber(""), null);
  for (const text of ["abc", "9 2", "1.2.3", "1e2", "0x10"]) assert.ok(Number.isNaN(parseNumber(text)), text);
});

test("profile/REQ-5 a step moves one step, starts at the start value and stops at the limits", () => {
  assert.equal(stepValue("waist_cm", 92, 1), 92.5);
  assert.equal(stepValue("waist_cm", 160, 1), 160);
  assert.equal(stepValue("waist_cm", 50, -1), 50);
  assert.equal(stepValue("waist_cm", null, 1), 85);
  assert.equal(stepValue("waist_cm", null, -1), 85);
  assert.equal(stepValue("goal_kg", null, 1, 81.5), 81.5);
  assert.equal(stepValue("weight_kg", 70.2, 1), 70.3);
  // A value between steps or outside the limits (old records) goes to the nearest valid one in that direction.
  assert.equal(stepValue("weight_kg", 74.45, 1), 74.5);
  assert.equal(stepValue("weight_kg", 74.45, -1), 74.4);
  assert.equal(stepValue("weight_kg", 28, 1), 30);
  for (const limit of Object.values(LIMITS)) assert.ok(limit.start >= limit.min && limit.start <= limit.max);
});

test("profile/REQ-6 the line under a measurement", () => {
  const line = (records: { date: string; value: number }[], changed = false) => recordLine("waist_cm", records, changed, TODAY);
  assert.equal(line([]), null);
  assert.equal(line([], true), null);
  assert.equal(line([{ date: "2026-11-10", value: 93.5 }]), "Medido el 10 nov");
  assert.equal(line([{ date: TODAY, value: 92 }, { date: "2026-11-10", value: 93.5 }]), "−1.5 cm desde el 10 nov");
  assert.equal(line([{ date: TODAY, value: 91.5 }, { date: "2026-11-10", value: 93.5 }]), "−2 cm desde el 10 nov");
  assert.equal(line([{ date: TODAY, value: 94 }, { date: "2025-11-10", value: 93.5 }]), "+0.5 cm desde el 10 nov 2025");
  assert.equal(line([{ date: TODAY, value: 92 }, { date: "2026-11-10", value: 92 }]), "Sin cambio desde el 10 nov");
  assert.equal(line([{ date: "2026-11-10", value: 92 }], true), "antes 92 cm");
});

test("profile/REQ-12 only what differs from the saved profile is a change, and the goal with its direction is one", () => {
  const data = saved();
  assert.deepEqual(edit(data, {}), {});
  assert.deepEqual(edit(data, { name: "Rafa", waist_cm: "91,5" }), { name: "Rafa", waist_cm: 91.5 });
  assert.deepEqual(edit(data, { name: " Rafael ", waist_cm: "92.0", weight_kg: "82" }), {});
  assert.deepEqual(edit(data, { goal_kg: "84", direction: "gain" }), { goal: { kg: 84, direction: "gain" } });
  assert.deepEqual(edit(data, { goal_kg: "", direction: null }), { goal: null });
  assert.deepEqual(edit(data, { notes: "Dolor de rodilla", birth_date: "1992-03-14", avatar: "egg", activity_goal_days: 5 }), { notes: "Dolor de rodilla", birth_date: "1992-03-14", avatar: "egg", activity_goal_days: 5 });
});

test("profile/REQ-8 a stored weight with two decimals is not a change by itself", () => {
  assert.deepEqual(edit(saved({ weight: { kg: 74.45, date: "2026-12-12" } }), {}), {});
});

test("profile/REQ-7 height can be emptied; an emptied weight or measurement is not a change", () => {
  assert.deepEqual(edit(saved(), { height_cm: "" }), { height_cm: null });
  assert.deepEqual(edit(saved(), { weight_kg: "", waist_cm: "" }), {});
});

test("profile/REQ-13 each refused field has its message, in page order", () => {
  assert.deepEqual(refusals({ waist_cm: 45, birth_date: "2027-01-01", email: "demo", name: "" }), [
    "name: Escribe tu nombre.",
    "email: Escribe un correo válido, por ejemplo nombre@correo.com.",
    "birth_date: Elige una fecha de nacimiento válida.",
    "waist_cm: Debe estar entre 50 y 160 cm."
  ]);
  assert.deepEqual(refusals({ waist_cm: 92.3 }), ["waist_cm: Usa pasos de 0.5, por ejemplo 92.5."]);
  assert.deepEqual(refusals({ height_cm: 174.5 }), ["height_cm: Usa centímetros enteros, por ejemplo 174."]);
  assert.deepEqual(refusals({ weight_kg: 70.55 }), ["weight_kg: Usa un solo decimal, por ejemplo 70.5."]);
  assert.deepEqual(refusals({ weight_kg: 28 }), ["weight_kg: Debe estar entre 30 y 150 kg."]);
  assert.deepEqual(refusals({ arm_cm: NaN }), ["arm_cm: Escribe un número."]);
  for (const birth of ["1906-12-15", "2026-02-30", "x"]) assert.equal(refusals({ birth_date: birth }).length, 1, birth);
  assert.deepEqual(refusals({ birth_date: "1906-12-16", height_cm: null, notes: null }), []);
  assert.deepEqual(refusals({ waist_cm: 50, thigh_cm: 100, height_cm: 220, weight_kg: 30 }), []);
});

test("profile/REQ-9 the goal keeps the weight-goal rules and messages", () => {
  assert.deepEqual(refusals({ goal: { kg: 84, direction: "lose" } }), ["goal_kg: Para disminuir, tu meta debe ser menor que tu peso actual (82.0 kg)."]);
  assert.deepEqual(refusals({ goal: { kg: 84, direction: "gain" } }), []);
  assert.deepEqual(refusals({ goal: { kg: NaN, direction: null } }), ["direction: Elige si quieres aumentar o disminuir de peso.", "goal_kg: Escribe tu meta en kilogramos."]);
  assert.deepEqual(refusals({ goal: null }), []);
});

test("profile/REQ-10 the goal is checked only when it changed, against the weight being saved", () => {
  assert.deepEqual(refusals({ weight_kg: 76 }), []);
  assert.deepEqual(refusals({ weight_kg: 75.5 }), []);
  assert.deepEqual(refusals({ weight_kg: 75, goal: { kg: 72, direction: "lose" } }), []);
  assert.deepEqual(refusals({ weight_kg: 75, goal: { kg: 76, direction: "lose" } }), ["goal_kg: Para disminuir, tu meta debe ser menor que tu peso actual (75.0 kg)."]);
  assert.deepEqual(refusals({ goal: { kg: 40, direction: "gain" } }, null), []);
});

test("metric-dials-goal/REQ-3 a goal of 30, 150 and 70.5 is accepted; 20, 29.9, 150.1 and 70.55 are not", () => {
  const refused = (kg: number) => validateProfile({ goal: { kg, direction: "lose" } }, { weight: null, today: "2026-12-15" }).length > 0;
  for (const kg of [30, 150, 70.5]) assert.equal(refused(kg), false, String(kg));
  for (const kg of [20, 29.9, 150.1, 70.55]) assert.equal(refused(kg), true, String(kg));
});

test("profile/REQ-20 REQ-23 the slider keys: arrows one step, Page ten, Home and End the limits", () => {
  const press = (key: string, shown = 92) => keyStep("waist_cm", shown, key);
  assert.deepEqual(["ArrowRight", "ArrowUp", "ArrowLeft", "ArrowDown", "PageUp", "PageDown", "Home", "End"].map((key) => press(key)), [92.5, 92.5, 91.5, 91.5, 97, 87, 50, 160]);
  assert.equal(press("a"), null);
  assert.equal(press("PageUp", 158), 160);
  assert.equal(keyStep("weight_kg", 81.9, "ArrowUp"), 82);
  assert.equal(keyStep("height_cm", 174, "PageDown"), 164);
});

test("profile/REQ-23 the tape settles on a step within the limits, whatever the value has", () => {
  assert.equal(settle("waist_cm", 92.26), 92.5);
  assert.equal(settle("waist_cm", 92.24), 92);
  assert.equal(settle("waist_cm", 20), 50);
  assert.equal(settle("thigh_cm", 900), 100);
  assert.equal(settle("weight_kg", 81.44), 81.4);
  assert.equal(settle("height_cm", 174.6), 175);
});

test("profile/REQ-21 Medirme opens on the first measurement never saved, or on the waist", () => {
  const one = [{ date: "2026-11-10", value: 50 }];
  assert.equal(firstToMeasure({ chest_cm: [], waist_cm: [], arm_cm: [], thigh_cm: [] }), "chest_cm");
  assert.equal(firstToMeasure({ chest_cm: one, waist_cm: one, arm_cm: [], thigh_cm: [] }), "arm_cm");
  assert.equal(firstToMeasure({ chest_cm: one, waist_cm: one, arm_cm: one, thigh_cm: one }), "waist_cm");
});
