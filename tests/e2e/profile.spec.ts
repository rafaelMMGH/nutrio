import { request as apiRequest, type APIRequestContext } from "@playwright/test";
import { sql } from "./database";
import { ask, chatUserId, clearGoalRows, createChatUser, deleteChatUser, expect, goalRows, seedLogs, serverLog, setGoalRow, setGoals, setName, test } from "./assistant-helpers";

// specs/profile: the Perfil page and its API, as their own user (assistant-helpers), so the main user is never touched.

const lit = (value: string) => `'${value.replace(/'/g, "''")}'`;
const me = () => lit(chatUserId());
const TODAY = "2026-12-15";

/** The user's measurement rows as "date|chest|waist|arm|thigh". */
const measurements = (user = me()) => sql(`select date, chest_cm, waist_cm, arm_cm, thigh_cm from body_measurements where user_id = ${user} order by date`).split("\n").filter(Boolean);
const privateRow = (user = me()) => sql(`select birth_date, height_cm, notes from profiles where user_id = ${user}`);
const column = (name: string) => sql(`select ${name} from users where id = ${me()}`);
const weights = () => sql(`select date, weight_kg, water_glasses, exercised from daily_logs where user_id = ${me()} order by date`).split("\n").filter(Boolean);

function seedMeasurements(rows: { date: string; chest?: number; waist?: number; arm?: number; thigh?: number }[]) {
  for (const { date, chest, waist, arm, thigh } of rows) {
    sql(
      `insert into body_measurements (id, user_id, date, chest_cm, waist_cm, arm_cm, thigh_cm, created_at, updated_at) values (${lit(`${chatUserId()}-m-${date}`)}, ${me()}, ${lit(date)}::date, ${chest ?? "null"}, ${waist ?? "null"}, ${arm ?? "null"}, ${thigh ?? "null"}, now(), now())`
    );
  }
}

test.beforeAll(() => {
  createChatUser("profile");
});
test.afterAll(() => deleteChatUser());
test.beforeEach(() => {
  sql(`delete from profiles where user_id = ${me()}; delete from body_measurements where user_id = ${me()}; update users set avatar = null, email = 'asistente-e2e-profile@local.test' where id = ${me()}`);
  setName("Rafael");
  setGoals({ weight: null, days: 4 });
  clearGoalRows();
  seedLogs([]);
});

test.describe("API @profile", () => {
  const put = (request: APIRequestContext, changes: Record<string, unknown>, { today = TODAY, headers = {} }: { today?: string; headers?: Record<string, string> } = {}) =>
    request.put("/api/profile", { data: { today, changes }, headers });

  test("profile/REQ-6 a measurement is one record per day: the same day replaces, earlier days stay, and only changed ones are recorded", async ({ chatContext }) => {
    seedMeasurements([{ date: "2026-11-10", chest: 104, waist: 93.5 }]);
    expect((await put(chatContext.request, { waist_cm: 92 })).status()).toBe(200);
    expect(measurements()).toEqual(["2026-11-10|104|93.5||", "2026-12-15||92||"]);

    const response = await put(chatContext.request, { waist_cm: 91.5 });
    expect(measurements()).toEqual(["2026-11-10|104|93.5||", "2026-12-15||91.5||"]);
    const { profile } = await response.json();
    expect(profile.records).toEqual({
      chest_cm: [{ date: "2026-11-10", value: 104 }],
      waist_cm: [{ date: TODAY, value: 91.5 }, { date: "2026-11-10", value: 93.5 }],
      arm_cm: [],
      thigh_cm: []
    });

    await put(chatContext.request, { arm_cm: 33 });
    expect(measurements()).toEqual(["2026-11-10|104|93.5||", "2026-12-15||91.5|33|"]);
  });

  test("profile/REQ-8 a changed weight is today's weight; other days and today's other data stay, and no weight change writes none", async ({ chatContext }) => {
    seedLogs([{ date: "2026-12-12", weight_kg: 82 }, { date: TODAY, water_glasses: 3, exercised: true }]);
    await put(chatContext.request, { name: "Rafa" });
    expect(weights()).toEqual(["2026-12-12|82|0|f", `${TODAY}||3|t`]);
    const { profile } = await (await put(chatContext.request, { weight_kg: 81.5 })).json();
    expect(weights()).toEqual(["2026-12-12|82|0|f", `${TODAY}|81.5|3|t`]);
    expect(profile.weight).toEqual({ kg: 81.5, date: TODAY });
  });

  test("profile/REQ-8 the dashboard's Deshacer still restores the weight a profile save replaced", async ({ chatContext }) => {
    seedLogs([{ date: TODAY, weight_kg: 82 }]);
    await put(chatContext.request, { weight_kg: 81.5 });
    const restored = await chatContext.request.post(`/api/daily-logs/${TODAY}/weight-restore`, { data: { today: TODAY, weight_kg: 82 } });
    expect(restored.status()).toBe(200);
    expect(weights()).toEqual([`${TODAY}|82|0|f`]);
  });

  test("profile/REQ-9 the goal writes the active goal and the month's row; removing it keeps the row", async ({ chatContext }) => {
    setGoalRow({ year: 2026, month: 10, goal_kg: 78, direction: "lose" });
    expect((await put(chatContext.request, { goal: { kg: 70, direction: "lose" } })).status()).toBe(200);
    expect((await put(chatContext.request, { goal: { kg: 80, direction: "gain" } })).status()).toBe(200);
    const rows = [{ year: 2026, month: 10, goal_kg: 78, direction: "lose" }, { year: 2026, month: 12, goal_kg: 80, direction: "gain" }];
    expect(column("weight_goal_kg")).toBe("80");
    expect(goalRows()).toEqual(rows);

    const { profile } = await (await put(chatContext.request, { goal: null })).json();
    expect(profile.goal).toBeNull();
    expect(column("weight_goal_kg")).toBe("");
    expect(goalRows()).toEqual(rows);
  });

  test("profile/REQ-10 the goal is checked against the weight saved with it, and a weight at or past the goal saves", async ({ chatContext }) => {
    seedLogs([{ date: "2026-12-12", weight_kg: 76.4 }]);
    setGoals({ weight: 76 });
    for (const weight_kg of [76, 75.5]) expect((await put(chatContext.request, { weight_kg })).status(), String(weight_kg)).toBe(200);
    expect(column("weight_goal_kg")).toBe("76");
    expect((await put(chatContext.request, { weight_kg: 75, goal: { kg: 75.2, direction: "lose" } })).status()).toBe(400);
    expect((await put(chatContext.request, { weight_kg: 75, goal: { kg: 72, direction: "lose" } })).status()).toBe(200);
    expect(weights().at(-1)).toBe(`${TODAY}|75|0|f`);
  });

  test("profile/REQ-12 NFR Privacy a failure after every write stores none of them, and the log has the operation and no value", async ({ chatContext }) => {
    const log = serverLog();
    const changes = { name: "Nadie", avatar: "egg", height_cm: 187, notes: "Secreto", weight_kg: 81.3, goal: { kg: 70.7, direction: "lose" }, waist_cm: 92.5 };
    const response = await put(chatContext.request, changes, { headers: { "x-e2e-fail": "profile" } });
    expect(response.status()).toBe(500);
    expect([column("name"), column("avatar"), column("weight_goal_kg")]).toEqual(["Rafael", "", ""]);
    expect([privateRow(), measurements(), weights(), goalRows()]).toEqual(["", [], [], []]);
    await expect.poll(() => log.since(), { timeout: 2000 }).toContain("[api/profile]");
    const entry = log.since().split("\n").find((line) => line.startsWith("[api/profile]")) ?? "";
    for (const value of ["Nadie", "187", "Secreto", "81.3", "70.7", "92.5"]) expect(entry).not.toContain(value);

    expect((await put(chatContext.request, changes)).status()).toBe(200);
    expect([column("name"), column("avatar"), column("weight_goal_kg")]).toEqual(["Nadie", "egg", "70.7"]);
    expect([privateRow(), measurements(), weights()]).toEqual(["|187|Secreto", [`${TODAY}||92.5||`], [`${TODAY}|81.3|0|f`]]);
  });

  test("profile/REQ-13 one refused field stores nothing, and an old weight outside the limits does not block the rest", async ({ chatContext }) => {
    for (const bad of [{ waist_cm: 92.3 }, { waist_cm: 45 }, { height_cm: 250 }, { weight_kg: 28 }, { birth_date: "2027-01-01" }, { email: "demo" }, { notes: "a".repeat(1001) }, { goal: { kg: 20, direction: "lose" } }]) {
      expect((await put(chatContext.request, { name: "Nadie", ...bad })).status(), JSON.stringify(bad).slice(0, 40)).toBe(400);
    }
    expect(column("name")).toBe("Rafael");
    expect([privateRow(), measurements(), weights()]).toEqual(["", [], []]);
    seedLogs([{ date: "2026-12-12", weight_kg: 28 }]);
    expect((await put(chatContext.request, { name: "Rafa" })).status()).toBe(200);
  });

  test("profile/REQ-2 REQ-7 birth date, height and notes are saved and can be emptied", async ({ chatContext }) => {
    await put(chatContext.request, { birth_date: "1992-03-14", height_cm: 174, notes: "Rodilla", activity_goal_days: 6 });
    expect(privateRow()).toBe("1992-03-14|174|Rodilla");
    expect(column("activity_goal_days")).toBe("6");
    const { profile } = await (await put(chatContext.request, { birth_date: null, height_cm: null, notes: null })).json();
    expect(privateRow()).toBe("||");
    expect([profile.birth_date, profile.height_cm, profile.notes]).toEqual([null, null, null]);
  });

  test("profile/REQ-16 another user's data is never touched, and no session means no access", async ({ chatContext, baseURL }) => {
    const other = lit("profile-other");
    const clean = () => sql(`delete from body_measurements where user_id = ${other}; delete from profiles where user_id = ${other}; delete from users where id = ${other}`);
    clean();
    try {
      sql(
        `insert into users (id, email, name, created_at, updated_at) values (${other}, 'profile-other@local.test', 'Otra', now(), now());` +
          `insert into profiles (user_id, height_cm, notes, created_at, updated_at) values (${other}, 160, 'De otra', now(), now());` +
          `insert into body_measurements (id, user_id, date, waist_cm, created_at, updated_at) values ('profile-other-m', ${other}, ${lit(TODAY)}::date, 70, now(), now())`
      );
      const { profile } = await (await put(chatContext.request, { waist_cm: 92, height_cm: 174 })).json();
      expect(profile.records.waist_cm).toEqual([{ date: TODAY, value: 92 }]);
      expect([privateRow(other), measurements(other)]).toEqual(["|160|De otra", [`${TODAY}||70||`]]);
    } finally {
      clean();
    }
    const anonymous = await apiRequest.newContext({ baseURL, storageState: { cookies: [], origins: [] } });
    expect((await anonymous.put("/api/profile", { data: { today: TODAY, changes: { name: "Nadie" } } })).status()).toBe(401);
    await anonymous.dispose();
  });

  test("profile/REQ-16 the private data is not in /api/auth/me, the dashboard, or the assistant's answer", async ({ chatContext }) => {
    expect((await put(chatContext.request, { birth_date: "1992-03-14", height_cm: 187, notes: "Secreto", waist_cm: 93.5 })).status()).toBe(200);
    const { user } = await (await chatContext.request.get("/api/auth/me")).json();
    expect(Object.keys(user).sort()).toEqual(["activity_goal_days", "avatar", "created_at", "deleted_at", "email", "id", "name", "updated_at", "weight_goal_kg"]);
    const home = await (await chatContext.request.get("/")).text();
    for (const value of ["Secreto", "1992-03-14", "waist_cm", "height_cm"]) expect(home).not.toContain(value);
    const { body } = await ask(chatContext.request, "¿Cuánto mide mi cintura?");
    expect(JSON.stringify(body)).not.toContain("93.5");
  });

  test("profile/REQ-17 signing in keeps the stored name and email", async ({ baseURL }) => {
    const main = () => sql("select name, email from users order by seq limit 1");
    const before = main();
    const visitor = await apiRequest.newContext({ baseURL, storageState: { cookies: [], origins: [] } });
    const response = await visitor.post("/api/auth/login", { data: { email: "otro@correo.com", name: "Otro" } });
    expect(response.status()).toBe(200);
    expect(main()).toBe(before);
    expect((await response.json()).user.name).toBe(before.split("|")[0]);
    await visitor.dispose();
  });
});
