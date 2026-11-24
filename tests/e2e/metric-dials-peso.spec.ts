import type { APIRequestContext } from "@playwright/test";
import { sql } from "./database";
import { chatUserId, createChatUser, deleteChatUser, expect, seedLogs, test } from "./assistant-helpers";

// specs/metric-dials-peso: the weight API (limits, the replaced weight, the verified Deshacer restore). The spec file runs
// as its own user (assistant-helpers), so nothing here touches the main user's logs.

const TODAY = new Date().toISOString().slice(0, 10);
const lit = (value: string) => `'${value.replace(/'/g, "''")}'`;

type Row = { weight: number | null; replaced: number | null; meals: string; sameStamp: boolean };
/** Today's row as stored: null when there is none. `sameStamp` is created_at = updated_at (a row the save just created). */
function row(): Row | null {
  const value = sql(
    `select coalesce(weight_kg::text, ''), coalesce(replaced_weight_kg::text, ''), array_to_string(meals_done, ','), (created_at = updated_at)::text from daily_logs where user_id = ${lit(chatUserId())} and date = ${lit(TODAY)}::date`
  );
  if (value === "") return null;
  const [weight, replaced, meals, sameStamp] = value.split("|");
  return { weight: weight === "" ? null : Number(weight), replaced: replaced === "" ? null : Number(replaced), meals, sameStamp: sameStamp === "true" };
}
const rowCount = () => Number(sql(`select count(*) from daily_logs where user_id = ${lit(chatUserId())}`));
/** Puts a row straight into the table, bypassing the API (a stored value the limits would reject). */
const store = (weight_kg: number | null) => seedLogs([{ date: TODAY, weight_kg }]);

test.beforeAll(() => {
  createChatUser("metric-dials-peso");
});
test.afterAll(() => deleteChatUser());
test.afterEach(() => seedLogs([]));

test.describe("API @metric-dials-peso", () => {
  const put = (request: APIRequestContext, data: unknown) => request.put(`/api/daily-logs/${TODAY}`, { data });
  const restore = (request: APIRequestContext, weight_kg: number | null, today = TODAY) =>
    request.post(`/api/daily-logs/${TODAY}/weight-restore`, { data: { today, weight_kg } });

  test("metric-dials-peso/REQ-11 REQ-10 a first save returns no replaced weight; later saves return what they replaced, and the day keeps one row", async ({ chatContext }) => {
    const first = await put(chatContext.request, { weight_kg: 71.5 });
    expect(first.status()).toBe(200);
    expect((await first.json()).log.replaced_weight_kg).toBeNull();
    expect(row()).toMatchObject({ weight: 71.5, replaced: null, sameStamp: true });

    const second = await put(chatContext.request, { weight_kg: 71.0 });
    expect((await second.json()).log.replaced_weight_kg).toBe(71.5);
    expect(row()).toMatchObject({ weight: 71.0, replaced: 71.5 });
    expect(rowCount()).toBe(1);
  });

  test("metric-dials-peso/REQ-14 a weight outside 30-150 or with two decimals is a 400 and changes nothing; 30.0 and 150.0 are saved", async ({ chatContext }) => {
    store(71.0);
    for (const weight_kg of [150.5, 29.9, 71.25, 28.0]) {
      expect((await put(chatContext.request, { weight_kg })).status(), String(weight_kg)).toBe(400);
    }
    expect(row()).toMatchObject({ weight: 71.0, replaced: null });
    for (const weight_kg of [30.0, 150.0]) expect((await put(chatContext.request, { weight_kg })).status(), String(weight_kg)).toBe(200);
  });

  test("metric-dials-peso/REQ-11 clearing the weight with null records the weight it replaced", async ({ chatContext }) => {
    store(71.0);
    expect((await put(chatContext.request, { weight_kg: null })).status()).toBe(200);
    expect(row()).toMatchObject({ weight: null, replaced: 71.0 });
  });

  test("metric-dials-peso/REQ-11 a meal save leaves the replaced weight as it was", async ({ chatContext }) => {
    await put(chatContext.request, { weight_kg: 71.0 });
    await put(chatContext.request, { weight_kg: 71.5 });
    expect((await put(chatContext.request, { meals_done: ["desayuno"] })).status()).toBe(200);
    expect(row()).toMatchObject({ weight: 71.5, replaced: 71.0, meals: "desayuno" });
  });

  test("metric-dials-peso/REQ-14 a restore with another day, 500 or 19.9 is a 400 and changes nothing", async ({ chatContext }) => {
    await put(chatContext.request, { weight_kg: 71.0 });
    await put(chatContext.request, { weight_kg: 71.5 });
    expect((await restore(chatContext.request, 71.0, "2000-01-01")).status()).toBe(400);
    for (const weight of [500, 19.9]) expect((await restore(chatContext.request, weight)).status(), String(weight)).toBe(400);
    expect(row()).toMatchObject({ weight: 71.5, replaced: 71.0 });
  });

  test("metric-dials-peso/REQ-14 a restore of a value the latest save did not replace, or with no row, is a 409 and changes nothing", async ({ chatContext }) => {
    expect((await restore(chatContext.request, 70.0)).status()).toBe(409);
    expect(row()).toBeNull();
    await put(chatContext.request, { weight_kg: 71.0 });
    await put(chatContext.request, { weight_kg: 71.5 });
    expect((await restore(chatContext.request, 70.0)).status()).toBe(409);
    expect(row()).toMatchObject({ weight: 71.5, replaced: 71.0 });
  });

  test("metric-dials-peso/REQ-14 REQ-11 a restore stores the replaced weight unchanged, even 28.0 or 28.04, and cannot be repeated", async ({ chatContext }) => {
    store(28.0);
    await put(chatContext.request, { weight_kg: 71.5 });
    const first = await restore(chatContext.request, 28.0);
    expect(first.status()).toBe(200);
    expect((await first.json()).log.weight_kg).toBe(28.0);
    expect(row()).toMatchObject({ weight: 28.0, replaced: 71.5 });
    // The column now holds 71.5, so restoring the earlier 28.0 again (or any other value) is rejected.
    expect((await restore(chatContext.request, 28.0)).status()).toBe(409);

    store(28.04);
    await put(chatContext.request, { weight_kg: 71.5 });
    expect((await restore(chatContext.request, 28.04)).status()).toBe(200);
    expect(row()).toMatchObject({ weight: 28.04 });
  });

  test("metric-dials-peso/REQ-18 two tabs: a restore after the other tab's later save is a 409 and today keeps the newer weight", async ({ chatContext }) => {
    store(71.0);
    await put(chatContext.request, { weight_kg: 71.5 }); // tab A
    await put(chatContext.request, { weight_kg: 72.0 }); // tab B
    expect((await restore(chatContext.request, 71.0)).status()).toBe(409);
    expect(row()).toMatchObject({ weight: 72.0 });
  });

  test("metric-dials-peso/REQ-11 restoring null deletes a row the save created and nothing else touched", async ({ chatContext }) => {
    await put(chatContext.request, { weight_kg: 71.5 });
    const response = await restore(chatContext.request, null);
    expect(response.status()).toBe(200);
    expect((await response.json()).log).toBeNull();
    expect(row()).toBeNull();
  });

  test("metric-dials-peso/REQ-11 restoring null keeps the row and its meal when a meal was ticked after the save", async ({ chatContext }) => {
    await put(chatContext.request, { weight_kg: 71.5 });
    await put(chatContext.request, { meals_done: ["desayuno"] });
    expect((await restore(chatContext.request, null)).status()).toBe(200);
    expect(row()).toMatchObject({ weight: null, meals: "desayuno" });
  });

  test("metric-dials-peso/REQ-11 a save on a row that already existed with no weight keeps the row when undone", async ({ chatContext }) => {
    seedLogs([{ date: TODAY, water_glasses: 0 }]);
    await put(chatContext.request, { weight_kg: 71.5 });
    expect((await restore(chatContext.request, null)).status()).toBe(200);
    expect(row()).toMatchObject({ weight: null });
  });
});
