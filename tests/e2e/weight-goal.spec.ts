import type { APIRequestContext } from "@playwright/test";
import { sql } from "./database";
import { ask, chatUserId, clearGoalRows, createChatUser, deleteChatUser, expect, goalRows, seedLogs, serverLog, setGoalRow, setGoals, test } from "./assistant-helpers";

// specs/metric-dials-goal: the goal API (this describe) and the "Meta de peso" section of Configuración. Every spec file
// runs as its own user (assistant-helpers), so nothing here touches the main user's goal or history.

const lit = (value: string) => `'${value.replace(/'/g, "''")}'`;
const savedGoal = () => {
  const value = sql(`select weight_goal_kg from users where id = ${lit(chatUserId())}`);
  return value === "" ? null : Number(value);
};
const TODAY = new Date().toISOString().slice(0, 10);

test.beforeAll(() => {
  createChatUser("weight-goal");
});
test.afterAll(() => deleteChatUser());

/** Puts the user's goal, history and logs back to nothing, so every test starts from the same place. */
function reset() {
  setGoals({ weight: null });
  clearGoalRows();
  seedLogs([]);
}
test.afterEach(reset);

test.describe("API @metric-dials-goal", () => {
  const put = (request: APIRequestContext, data: unknown, headers: Record<string, string> = {}) => request.put("/api/goals", { data, headers });
  const body = (goal: number | null, direction: "gain" | "lose" | undefined, month = 11) => ({ weight_goal_kg: goal, direction, year: 2026, month });

  test("metric-dials-goal/REQ-2 a save writes the active goal and the month's row, and the same month replaces it", async ({ chatContext }) => {
    expect((await put(chatContext.request, body(70, "lose"))).status()).toBe(200);
    expect(savedGoal()).toBe(70);
    expect(goalRows()).toEqual([{ year: 2026, month: 11, goal_kg: 70, direction: "lose" }]);

    expect((await put(chatContext.request, body(80, "gain"))).status()).toBe(200);
    expect(savedGoal()).toBe(80);
    expect(goalRows()).toEqual([{ year: 2026, month: 11, goal_kg: 80, direction: "gain" }]);
  });

  test("metric-dials-goal/REQ-5 removal clears the goal, keeps every row and writes none", async ({ chatContext }) => {
    await put(chatContext.request, body(70, "lose"));
    const response = await put(chatContext.request, { weight_goal_kg: null });
    expect(response.status()).toBe(200);
    expect(savedGoal()).toBeNull();
    expect(goalRows()).toEqual([{ year: 2026, month: 11, goal_kg: 70, direction: "lose" }]);
  });

  test("metric-dials-goal/REQ-3 with a logged weight the direction must agree with it, and a refusal changes nothing", async ({ chatContext }) => {
    seedLogs([{ date: TODAY, weight_kg: 74.5 }]);
    setGoals({ weight: 72 });
    setGoalRow({ year: 2026, month: 10, goal_kg: 72, direction: "lose" });
    for (const [goal, direction] of [[74.6, "lose"], [74.5, "lose"], [74.5, "gain"], [74.4, "gain"]] as const) {
      expect((await put(chatContext.request, body(goal, direction))).status(), `${direction} ${goal}`).toBe(400);
    }
    expect(savedGoal()).toBe(72);
    expect(goalRows()).toEqual([{ year: 2026, month: 10, goal_kg: 72, direction: "lose" }]);

    expect((await put(chatContext.request, body(74.4, "lose"))).status()).toBe(200);
    expect(savedGoal()).toBe(74.4);
  });

  test("metric-dials-goal/REQ-3 REQ-13 a goal out of range or with two decimals, without a direction, or in a month that does not exist is a 400", async ({ chatContext }) => {
    for (const data of [body(20, "lose"), body(70.55, "lose"), body(150.1, "gain"), body(70, undefined), body(70, "lose", 13), body(70, "lose", 0)]) {
      expect((await put(chatContext.request, data)).status(), JSON.stringify(data)).toBe(400);
    }
    expect(savedGoal()).toBeNull();
    expect(goalRows()).toEqual([]);
  });

  test("metric-dials-goal/REQ-3 with no logged weight, gain 30 and gain 40 are saved", async ({ chatContext }) => {
    expect((await put(chatContext.request, body(30, "gain"))).status()).toBe(200);
    expect((await put(chatContext.request, body(40, "gain"))).status()).toBe(200);
    expect(savedGoal()).toBe(40);
  });

  test("metric-dials-goal/REQ-2 two overlapping saves leave one row whose goal is the active goal", async ({ chatContext }) => {
    await Promise.all([put(chatContext.request, body(70, "lose")), put(chatContext.request, body(80, "gain"))]);
    const rows = goalRows();
    expect(rows).toHaveLength(1);
    expect(rows[0].goal_kg).toBe(savedGoal());
  });

  test("metric-dials-goal/REQ-12 a save never touches another user, and validates with the signed-in user's weights only", async ({ chatContext }) => {
    const other = "weight-goal-other";
    const cleanOther = () => sql(`delete from daily_logs where user_id = ${lit(other)}; delete from weight_goal_months where user_id = ${lit(other)}; delete from users where id = ${lit(other)}`);
    cleanOther();
    try {
      sql(
        `insert into users (id, email, name, weight_goal_kg, created_at, updated_at) values (${lit(other)}, 'weight-goal-other@local', 'Otro', 75, now(), now());` +
          `insert into daily_logs (id, user_id, date, water_glasses, weight_kg, created_at, updated_at) values ('weight-goal-other-log', ${lit(other)}, ${lit(TODAY)}::date, 0, 80, now(), now());` +
          `insert into weight_goal_months (id, user_id, year, month, goal_kg, direction, created_at, updated_at) values ('wgm-weight-goal-other', ${lit(other)}, 2026, 11, 75, 'lose', now(), now())`
      );
      // The other user weighs 80, so gain 40 would be refused if their weights were used; this user has no weights.
      expect((await put(chatContext.request, body(40, "gain"))).status()).toBe(200);
      expect(sql(`select weight_goal_kg, (select count(*) from weight_goal_months where user_id = ${lit(other)}) from users where id = ${lit(other)}`)).toBe("75|1");
      expect(sql(`select goal_kg, direction from weight_goal_months where user_id = ${lit(other)}`)).toBe("75|lose");
    } finally {
      cleanOther();
    }
  });

  test("metric-dials-goal/REQ-13 the daily log still takes a weight of 20 (weight limits are not this feature's)", async ({ chatContext }) => {
    expect((await chatContext.request.put(`/api/daily-logs/${TODAY}`, { data: { weight_kg: 20 } })).status()).toBe(200);
  });

  test("metric-dials-goal/REQ-7 after a save the assistant reads the new goal", async ({ chatContext }) => {
    await put(chatContext.request, body(70, "lose"));
    const { body: answer } = await ask(chatContext.request, "¿Cuál es mi meta de peso?");
    expect(answer.answer).toBe("Tu meta de peso es 70 kg.");
  });

  test("metric-dials-goal/REQ-9 a failing save is a 500 that logs the operation and no value", async ({ chatContext }) => {
    const log = serverLog();
    const response = await put(chatContext.request, body(70, "lose"), { "x-e2e-fail": "goals" });
    expect(response.status()).toBe(500);
    expect(savedGoal()).toBeNull();
    await expect.poll(() => log.since(), { timeout: 2000 }).toContain("[api/goals]");
    // The entry's first line carries the operation and the error message; the stack below it holds line numbers.
    const entry = log.since().split("\n").find((line) => line.startsWith("[api/goals]")) ?? "";
    expect(entry).toContain("save-goal");
    expect(entry).not.toContain("70");
  });
});
