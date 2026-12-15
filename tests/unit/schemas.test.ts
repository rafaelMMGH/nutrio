import assert from "node:assert/strict";
import { test } from "node:test";
import { MAX_MESSAGE } from "@/lib/assistant";
import { cartItemSchema, chatSchema, dailyLogSchema, goalsSchema, profileSchema, weightRestoreSchema } from "@/lib/validation/schemas";

// REQ-4: the request is { message }; scope and recipe_id from old clients are dropped (contract).
test("chatSchema strips scope and recipe_id", () => {
  assert.deepEqual(chatSchema.parse({ message: "¿Qué hay en mi carrito?", scope: "Receta", recipe_id: "rec-1" }), { message: "¿Qué hay en mi carrito?" });
  assert.deepEqual(chatSchema.parse({ message: "hola" }), { message: "hola" });
});

test("chatSchema trims the message and keeps the 1 to 500 limit on the trimmed text", () => {
  assert.deepEqual(chatSchema.parse({ message: `  ${"a".repeat(MAX_MESSAGE)}  ` }), { message: "a".repeat(MAX_MESSAGE) });
  for (const message of ["", "   ", "a".repeat(MAX_MESSAGE + 1), 42]) assert.throws(() => chatSchema.parse({ message }), JSON.stringify(message));
});

// Bug period-planner-days: a recipe cart item may not plan fewer than one day (0-day items counted as 1).
test("cartItemSchema rejects a recipe item planned for less than one day", () => {
  const recipe = (period_days: unknown) => ({ source_type: "recipe", source_id: "rec-1", period_days });
  for (const days of [0, 0.5, -1, null]) assert.throws(() => cartItemSchema.parse(recipe(days)), String(days));
  for (const days of [1, 3]) assert.equal(cartItemSchema.parse(recipe(days)).source_type, "recipe");
  assert.equal(cartItemSchema.parse({ source_type: "recipe", source_id: "rec-1" }).source_type, "recipe");
});

test("cartItemSchema still accepts the manual and shopping_list shapes", () => {
  assert.ok(cartItemSchema.parse({ source_type: "manual", name: "Sal", quantity: 1 }));
  assert.ok(cartItemSchema.parse({ source_type: "shopping_list", source_id: "list-1", period_days: 0 }));
});

// metric-dials-goal/REQ-3, REQ-13: the goals body.
const save = (goal: number, extra: Record<string, unknown> = {}) => ({ weight_goal_kg: goal, direction: "lose", year: 2026, month: 11, ...extra });

test("metric-dials-goal/REQ-3 goalsSchema accepts 30, 150 and 70.5, and rejects 20, 29.9, 150.1 and 70.55", () => {
  for (const goal of [30, 150, 70.5]) assert.equal(goalsSchema.safeParse(save(goal)).success, true, String(goal));
  for (const goal of [20, 29.9, 150.1, 70.55]) assert.equal(goalsSchema.safeParse(save(goal)).success, false, String(goal));
});

test("metric-dials-goal/REQ-13 a goal needs a direction, a year and a month that exist", () => {
  const without = (key: string) => Object.fromEntries(Object.entries(save(70)).filter(([name]) => name !== key));
  const [noDirection, noYear, noMonth] = ["direction", "year", "month"].map(without);
  for (const body of [noDirection, noYear, noMonth, save(70, { month: 0 }), save(70, { month: 13 }), save(70, { month: 1.5 }), save(70, { year: 2026.5 }), save(70, { direction: "up" })]) {
    assert.equal(goalsSchema.safeParse(body).success, false, JSON.stringify(body));
  }
});

test("metric-dials-goal/REQ-5 REQ-13 removal and the activity goal alone are accepted", () => {
  assert.equal(goalsSchema.safeParse({ weight_goal_kg: null }).success, true);
  assert.equal(goalsSchema.safeParse({ activity_goal_days: 3 }).success, true);
});

test("metric-dials-peso/REQ-14 a daily log rejects weight 20 and anything outside 30-150 in tenths", () => {
  for (const weight_kg of [150.5, 29.9, 71.25, 28.0, 20]) assert.equal(dailyLogSchema.safeParse({ weight_kg }).success, false, String(weight_kg));
  for (const weight_kg of [30.0, 150.0, 71.5, null]) assert.equal(dailyLogSchema.safeParse({ weight_kg }).success, true, String(weight_kg));
  assert.equal(dailyLogSchema.safeParse({ meals_done: ["a"], water_glasses: 3, exercised: true }).success, true);
});

test("metric-dials-peso/REQ-14 the restore takes 20-400 with any decimals or null, and today as a date", () => {
  const restore = (weight_kg: unknown, today: unknown = "2026-11-23") => weightRestoreSchema.safeParse({ today, weight_kg }).success;
  for (const weight of [28.0, 28.04, 20, 400, null]) assert.equal(restore(weight), true, String(weight));
  for (const weight of [19.9, 500]) assert.equal(restore(weight), false, String(weight));
  for (const today of ["23-11-2026", "", 5, null]) assert.equal(restore(71, today), false, String(today));
});

// specs/profile: the body of PUT /api/profile. Limits and messages are validateProfile's (profile.test.ts).
const profileBody = (changes: Record<string, unknown>, today: unknown = "2026-12-15") => profileSchema.safeParse({ today, changes }).success;

test("profile/REQ-13 the profile body takes only known fields, at least one, and a real date", () => {
  assert.equal(profileBody({ name: "Rafa", waist_cm: 92.5, goal: { kg: 70, direction: "lose" } }), true);
  for (const changes of [{}, { gender: "x" }, { user_id: "other", name: "Rafa" }, { avatar: "pizza" }, { activity_goal_days: 0 }, { activity_goal_days: 8 }, { name: "a".repeat(81) }, { notes: "a".repeat(1001) }, { goal: { kg: 70 } }, { goal: { kg: 70, direction: "up" } }, { waist_cm: "92" }]) {
    assert.equal(profileBody(changes), false, JSON.stringify(changes).slice(0, 60));
  }
  assert.equal(profileBody({ notes: "a".repeat(1000) }), true);
  for (const today of ["2026-02-30", "15/12/2026", null]) assert.equal(profileBody({ name: "Rafa" }, today), false, String(today));
});

test("profile/REQ-7 only the optional fields and the goal can be emptied", () => {
  for (const key of ["avatar", "birth_date", "notes", "height_cm", "goal"]) assert.equal(profileBody({ [key]: null }), true, key);
  for (const key of ["name", "email", "activity_goal_days", "weight_kg", "chest_cm", "waist_cm", "arm_cm", "thigh_cm"]) assert.equal(profileBody({ [key]: null }), false, key);
});
