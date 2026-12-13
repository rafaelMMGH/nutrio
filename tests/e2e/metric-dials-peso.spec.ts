import type { APIRequestContext, Locator, Page, Route } from "@playwright/test";
import { sql } from "./database";
import { ask, chatUserId, clearGoalRows, createChatUser, deleteChatUser, expect, goalRows, seedLogs, setGoalRow, setGoals, test } from "./assistant-helpers";
import { expectIssues } from "./fixtures";
import { contrast, effectiveBackground, seedTheme, toRgb, type Theme } from "./theme-helpers";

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
test.afterEach(() => {
  seedLogs([]);
  clearGoalRows();
  setGoals({ weight: null });
});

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

/* ---------- The Peso dial (US1: REQ-1 to REQ-7, REQ-9, REQ-10, REQ-12, REQ-15, REQ-19) ---------- */

// The page runs as the spec file's own user, who has no plan: Peso does not depend on one (REQ-2).
const dayKey = (date: Date) => `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
const daysAgo = (days: number) => {
  const now = new Date();
  return dayKey(new Date(now.getFullYear(), now.getMonth(), now.getDate() - days));
};
const LOCAL_TODAY = daysAgo(0);

type Scenario = { weight?: number | null; goal?: number; direction?: "gain" | "lose"; weightDaysAgo?: number };
/** The weight history and the goal as the page will read them; `direction` left out means a goal with no history row (inferred). */
function scenario({ weight = null, goal, direction, weightDaysAgo = 1 }: Scenario) {
  seedLogs(weight === null ? [] : [{ date: daysAgo(weightDaysAgo), weight_kg: weight }]);
  if (goal === undefined) return;
  setGoals({ weight: goal });
  if (direction) {
    const now = new Date();
    setGoalRow({ year: now.getFullYear(), month: now.getMonth() + 1, goal_kg: goal, direction });
  }
}

const card = (page: Page) => page.locator(".nt-metrics");
const slider = (page: Page) => card(page).getByRole("slider", { name: "Peso", exact: true });
// `has` is queried inside the tile, so the inner locator must not start from the card again.
const tileOf = (page: Page) => card(page).locator(".nt-gauges > *").filter({ has: page.getByRole("slider", { name: "Peso", exact: true }) });
const readout = (page: Page) => tileOf(page).locator(".nt-dial-readout");

async function open(page: Page, size?: { width: number; height: number }) {
  if (size) await page.setViewportSize(size);
  await page.goto("/");
  await expect(page.locator(".nt-dash h1")).toHaveText("Dashboard");
  await page.waitForLoadState("networkidle");
  await expect(slider(page)).toBeVisible();
}

/** The page clock is installed before the page loads and paused after it, so the test decides how much time passes. */
async function openOnClock(page: Page) {
  await page.clock.install({ time: new Date() });
  await open(page);
  await page.clock.pauseAt(new Date(Date.now() + 1_000));
}

/** The weight PUTs the page sends, in order. */
function trackPuts(page: Page) {
  const puts: { date: string; body: { weight_kg?: number | null } }[] = [];
  page.on("request", (request) => {
    if (request.method() === "PUT" && request.url().includes("/api/daily-logs/")) puts.push({ date: request.url().split("/").pop()!, body: request.postDataJSON() });
  });
  return puts;
}

const savedResponse = (page: Page) => page.waitForResponse((r) => r.url().includes("/api/daily-logs/") && r.request().method() === "PUT" && r.status() < 400);
const storedToday = () => sql(`select weight_kg from daily_logs where user_id = ${lit(chatUserId())} and date = ${lit(LOCAL_TODAY)}::date`);
const todayRows = () => Number(sql(`select count(*) from daily_logs where user_id = ${lit(chatUserId())} and date = ${lit(LOCAL_TODAY)}::date`));
const attr = (locator: Locator, name: string) => locator.getAttribute(name).then(Number);

/** Turns the knob by `degrees` clockwise (the dial sweeps 270°) with a mouse drag; `hold` waits so the release is a placement, not a flick. */
async function drag(page: Page, degrees: number, { hold = true, release = true }: { hold?: boolean; release?: boolean } = {}) {
  const box = (await slider(page).boundingBox())!;
  const [cx, cy, radius] = [box.x + box.width / 2, box.y + box.height / 2, box.width * 0.35];
  await page.mouse.move(cx, cy - radius);
  await page.mouse.down();
  const steps = Math.max(2, Math.ceil(Math.abs(degrees) / 6));
  for (let step = 1; step <= steps; step++) {
    const angle = (degrees * step * Math.PI) / (180 * steps);
    await page.mouse.move(cx + radius * Math.sin(angle), cy - radius * Math.cos(angle));
  }
  if (hold) await page.waitForTimeout(150);
  if (release) await page.mouse.up();
}
/** Degrees of needle travel for `kg` on a scale of `span` kg. */
const degreesFor = (kg: number, span: number) => (270 * kg) / span;

test.describe("Peso dial @metric-dials-peso", () => {
  test("metric-dials-peso/REQ-1 clicking or pressing Enter on the Peso tile opens no dialog and sends nothing", async ({ chat }) => {
    scenario({ weight: 71.0 });
    await open(chat);
    const puts = trackPuts(chat);
    await tileOf(chat).locator(".nt-gauge-label").click();
    await slider(chat).focus();
    await chat.keyboard.press("Enter");
    await expect(chat.getByRole("dialog")).toHaveCount(0);
    await expect(chat.getByRole("button", { name: /Registrar peso/ })).toHaveCount(0);
    await chat.waitForTimeout(800);
    expect(puts).toEqual([]);
  });

  test("metric-dials-peso/REQ-2 the latest weight shows on every tab, however old", async ({ chat }) => {
    scenario({ weight: 72.0, weightDaysAgo: 10 });
    await open(chat);
    for (const tab of ["Semana", "Mes", "Año", "Histórico", "Semana"]) {
      await card(chat).getByRole("tab", { name: tab, exact: true }).click();
      await expect(card(chat).getByRole("tab", { name: tab, exact: true })).toHaveAttribute("aria-selected", "true");
      await expect(readout(chat)).toHaveText("72.0");
      await expect(slider(chat)).toHaveAttribute("aria-valuetext", "72.0 kg");
    }
  });

  test("metric-dials-peso/REQ-3 before the first weight the readout is a dash and the needle rests at 50, inside the limits", async ({ chat }) => {
    scenario({});
    await open(chat);
    await expect(readout(chat)).toHaveText("—");
    await expect(slider(chat)).toHaveAttribute("aria-valuetext", "Sin registro de peso");
    await expect(slider(chat)).toHaveAttribute("aria-valuenow", "50");
    scenario({ goal: 70, direction: "lose" });
    await open(chat);
    await expect(slider(chat)).toHaveAttribute("aria-valuenow", "65");
    scenario({ goal: 40, direction: "gain" });
    await open(chat);
    await expect(slider(chat)).toHaveAttribute("aria-valuenow", "45");
    await expect(readout(chat)).toHaveText("—");
  });

  test("metric-dials-peso/REQ-4 the limits follow the weight, the goal and its direction (also an inferred one)", async ({ chat }) => {
    for (const [name, data, min, max] of [
      ["W 74.5, no goal", { weight: 74.5 }, 69.5, 79.5],
      ["Aumentar 80, W 82", { weight: 82, goal: 80, direction: "gain" }, 77, 87],
      ["Disminuir 70, W 68", { weight: 68, goal: 70, direction: "lose" }, 63, 73],
      ["a goal of 70 with no history row, W 74.5 (inferred: lose)", { weight: 74.5, goal: 70 }, 65, 79.5]
    ] as const) {
      scenario(data as Scenario);
      await open(chat);
      await expect(slider(chat), name).toHaveAttribute("aria-valuemin", String(min));
      await expect(slider(chat), name).toHaveAttribute("aria-valuemax", String(max));
      clearGoalRows();
      setGoals({ weight: null });
    }
  });

  test("metric-dials-peso/REQ-6 a stored weight outside 30-150 shows its real number and the needle rests at the nearest end", async ({ chat }) => {
    scenario({ weight: 28.0 });
    await open(chat);
    await expect(readout(chat)).toHaveText("28.0");
    await expect(slider(chat)).toHaveAttribute("aria-valuemin", "30");
    await expect(slider(chat)).toHaveAttribute("aria-valuemax", "35");
    await expect(slider(chat)).toHaveAttribute("aria-valuenow", "30");
    scenario({ weight: 160.5 });
    await open(chat);
    await expect(readout(chat)).toHaveText("160.5");
    await expect(slider(chat)).toHaveAttribute("aria-valuemin", "145");
    await expect(slider(chat)).toHaveAttribute("aria-valuemax", "150");
    await expect(slider(chat)).toHaveAttribute("aria-valuenow", "150");
  });

  test("metric-dials-peso/REQ-7 keys step 0.1, pages a tenth of the scale, Home and End the limits; the wheel turns only a focused knob", async ({ chat }) => {
    scenario({ weight: 71.0 });
    await openOnClock(chat);
    const knob = slider(chat);
    await knob.focus();
    for (let press = 0; press < 5; press++) await chat.keyboard.press("ArrowUp");
    await expect(knob).toHaveAttribute("aria-valuenow", "71.5");
    for (let press = 0; press < 5; press++) await chat.keyboard.press("ArrowDown");
    await expect(knob).toHaveAttribute("aria-valuenow", "71");
    await chat.keyboard.press("PageUp");
    await expect(knob).toHaveAttribute("aria-valuenow", "72");
    await chat.keyboard.press("PageDown");
    await chat.keyboard.press("PageDown");
    await expect(knob).toHaveAttribute("aria-valuenow", "70");
    await chat.keyboard.press("Home");
    await expect(knob).toHaveAttribute("aria-valuenow", "66");
    await chat.keyboard.press("End");
    await expect(knob).toHaveAttribute("aria-valuenow", "76");
    await chat.keyboard.press("Home");
    await chat.keyboard.press("PageUp");
    await expect(knob).toHaveAttribute("aria-valuenow", "67");

    // The wheel: nothing while the pointer is over an unfocused knob, a step once it has focus.
    await chat.evaluate(() => (document.activeElement as HTMLElement).blur());
    const box = (await knob.boundingBox())!;
    await chat.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
    await chat.mouse.wheel(0, -40);
    await expect(knob).toHaveAttribute("aria-valuenow", "67");
    await knob.focus();
    await chat.mouse.wheel(0, -40);
    await expect(knob).toHaveAttribute("aria-valuenow", "67.1");
  });

  test("metric-dials-peso/REQ-7 a double-click on the knob changes and saves nothing", async ({ chat }) => {
    scenario({ weight: 71.0 });
    await open(chat);
    const puts = trackPuts(chat);
    await slider(chat).dblclick();
    await chat.waitForTimeout(900);
    await expect(readout(chat)).toHaveText("71.0");
    expect(puts).toEqual([]);
  });

  test("@smoke metric-dials-peso/REQ-9 dragging 71.0 to 71.5 and releasing sends exactly one save of 71.5", async ({ chat }) => {
    scenario({ weight: 71.0 });
    await open(chat);
    const puts = trackPuts(chat);
    await Promise.all([savedResponse(chat), drag(chat, degreesFor(0.5, 10))]);
    await expect(slider(chat)).toHaveAttribute("aria-valuenow", "71.5");
    await chat.waitForTimeout(900);
    expect(puts.map((put) => put.body.weight_kg)).toEqual([71.5]);
    expect(puts[0].date).toBe(LOCAL_TODAY);
    expect(Number(storedToday())).toBe(71.5);
  });

  test("metric-dials-peso/REQ-9 a flick sends nothing at release and one save when the needle settles", async ({ chat }) => {
    scenario({ weight: 71.0 });
    await open(chat);
    const puts = trackPuts(chat);
    await drag(chat, degreesFor(1, 10), { hold: false });
    expect(puts, "nothing at release").toEqual([]);
    await expect.poll(() => puts.length, { timeout: 8_000 }).toBe(1);
    await chat.waitForTimeout(900);
    expect(puts, "one save for the whole flick").toHaveLength(1);
    expect(puts[0].body.weight_kg).toBe(Number(await slider(chat).getAttribute("aria-valuenow")));
  });

  test("metric-dials-peso/REQ-9 keys at 0, 500 and 1,000 ms save once, 600 ms after the last", async ({ chat }) => {
    scenario({ weight: 71.0 });
    await openOnClock(chat);
    const puts = trackPuts(chat);
    await slider(chat).focus();
    await chat.keyboard.press("ArrowUp");
    await chat.clock.runFor(500);
    await chat.keyboard.press("ArrowUp");
    await chat.clock.runFor(500);
    await chat.keyboard.press("ArrowUp");
    await chat.clock.runFor(599);
    expect(puts).toEqual([]);
    await chat.clock.runFor(2);
    await expect.poll(() => puts.length).toBe(1);
    expect(puts[0].body.weight_kg).toBe(71.3);
  });

  test("metric-dials-peso/REQ-9 a release at the saved value saves nothing", async ({ chat }) => {
    scenario({ weight: 71.0 });
    await open(chat);
    const puts = trackPuts(chat);
    await drag(chat, degreesFor(0.5, 10), { release: false });
    await expect(slider(chat)).toHaveAttribute("aria-valuenow", "71.5");
    const box = (await slider(chat).boundingBox())!;
    const [cx, cy, radius] = [box.x + box.width / 2, box.y + box.height / 2, box.width * 0.35];
    await chat.mouse.move(cx, cy - radius, { steps: 4 });
    await chat.waitForTimeout(150);
    await chat.mouse.up();
    await expect(slider(chat)).toHaveAttribute("aria-valuenow", "71");
    await chat.waitForTimeout(1_000);
    expect(puts).toEqual([]);
  });

  test("metric-dials-peso/REQ-10 saving 71.5 and then 71.2 leaves one record for today holding 71.2", async ({ chat }) => {
    scenario({ weight: 71.0 });
    await open(chat);
    const knob = slider(chat);
    await knob.focus();
    for (let press = 0; press < 5; press++) await chat.keyboard.press("ArrowUp");
    await savedResponse(chat);
    await expect.poll(storedToday).toBe("71.5");
    for (let press = 0; press < 3; press++) await chat.keyboard.press("ArrowDown");
    await savedResponse(chat);
    await expect.poll(storedToday).toBe("71.2");
    expect(todayRows()).toBe(1);
  });

  test("metric-dials-peso/REQ-5 the limits stay during a turn and follow the new weight after the save", async ({ chat }) => {
    scenario({ weight: 80, goal: 70, direction: "lose" });
    await open(chat);
    await expect(slider(chat)).toHaveAttribute("aria-valuemin", "65");
    await expect(slider(chat)).toHaveAttribute("aria-valuemax", "85");
    await drag(chat, -degreesFor(12, 20), { release: false });
    await expect(slider(chat)).toHaveAttribute("aria-valuenow", "68");
    expect([await attr(slider(chat), "aria-valuemin"), await attr(slider(chat), "aria-valuemax")], "during the drag").toEqual([65, 85]);
    await Promise.all([savedResponse(chat), chat.mouse.up()]);
    await expect(slider(chat)).toHaveAttribute("aria-valuemin", "63");
    await expect(slider(chat)).toHaveAttribute("aria-valuemax", "73");
    await expect(readout(chat)).toHaveText("68.0");
  });

  test.describe("a failed save", () => {
    test.use({ expectedIssues: expectIssues(/PUT \/api\/daily-logs\/.* → 500/, /Failed to load resource.*500/, /\[peso\]/) });

    test("@smoke metric-dials-peso/REQ-12 returns the dial to 71.0, says so, keeps the limits and logs the operation without the weight", async ({ chat }) => {
      scenario({ weight: 71.0 });
      await open(chat);
      const logged: string[] = [];
      chat.on("console", (message) => message.type() === "error" && logged.push(message.text()));
      await chat.route("**/api/daily-logs/*", (route) => (route.request().method() === "PUT" ? route.fulfill({ status: 500, body: "{}" }) : route.continue()));
      await drag(chat, degreesFor(0.5, 10));
      await expect(chat.getByText("No se pudo guardar tu peso. Intenta de nuevo.")).toBeVisible();
      await expect(slider(chat)).toHaveAttribute("aria-valuenow", "71");
      await expect(readout(chat)).toHaveText("71.0");
      expect([await attr(slider(chat), "aria-valuemin"), await attr(slider(chat), "aria-valuemax")]).toEqual([66, 76]);
      const peso = logged.filter((line) => line.includes("[peso]"));
      expect(peso.some((line) => line.includes("save-weight")), `logged: ${logged.join(" | ")}`).toBe(true);
      expect(peso.join(" ")).not.toContain("71.5");
      expect(storedToday()).toBe("");
    });
  });

  test("metric-dials-peso/REQ-19 Tab from the period tabs reaches the Peso slider; the read-only dials take no focus", async ({ chat }) => {
    scenario({ weight: 71.0 });
    await open(chat);
    await card(chat).getByRole("tab", { selected: true }).focus();
    const reached: string[] = [];
    for (let press = 0; press < 4 && !reached.includes("slider"); press++) {
      await chat.keyboard.press("Tab");
      reached.push(await chat.evaluate(() => document.activeElement?.getAttribute("role") ?? document.activeElement?.tagName ?? ""));
    }
    expect(reached).toContain("slider");
    expect(reached).not.toContain("meter");
    await expect(slider(chat)).toBeFocused();
    await expect(slider(chat)).toHaveAttribute("aria-valuemin");
    await expect(slider(chat)).toHaveAttribute("aria-valuemax");
    await expect(slider(chat)).toHaveAttribute("aria-valuenow");
  });
});

/* ---------- The Deshacer toast and announcements (US1: REQ-9, REQ-11, REQ-16, REQ-18, REQ-21, REQ-22) ---------- */

const live = (page: Page) => page.locator("section[aria-live='polite']");
const undoButton = (page: Page) => page.getByRole("button", { name: "Deshacer", exact: true });
const status = (page: Page) => tileOf(page).getByRole("status");
const toasts = (page: Page) => page.locator("[data-sonner-toast]");
/** Presses ArrowUp (or ArrowDown) `presses` times on the focused knob and waits for the one save that follows. */
async function keySave(page: Page, presses: number, key = "ArrowUp") {
  await slider(page).focus();
  const saved = savedResponse(page);
  for (let press = 0; press < presses; press++) await page.keyboard.press(key);
  await saved;
}
/** The needle's angle in degrees, read from the transform of the element that turns. */
const needleAngle = (page: Page) =>
  tileOf(page)
    .locator(".nt-dial-turn")
    .evaluate((node) => {
      const m = new DOMMatrixReadOnly(getComputedStyle(node).transform);
      return (Math.atan2(m.b, m.a) * 180) / Math.PI;
    });
/** Under the paused page clock sonner adds its toast from a timer: let the clock run in small steps until Deshacer shows. */
async function toastOnClock(page: Page) {
  await expect.poll(async () => (await page.clock.runFor(20), await undoButton(page).count())).toBe(1);
}
/** sonner removes a dismissed toast from timers it only starts after React has rendered, so the clock must keep running until it is gone. */
async function goneOnClock(page: Page) {
  await expect.poll(async () => (await page.clock.runFor(50), await undoButton(page).count())).toBe(0);
}
const dialReadouts = (page: Page) => card(page).locator(".nt-gauges .nt-dial-readout").allTextContents();

test.describe("Deshacer toast @metric-dials-peso", () => {
  test("@smoke metric-dials-peso/REQ-9 REQ-21 a save shows 'Peso guardado: 71.5 kg · Deshacer' in the polite region without moving focus", async ({ chat }) => {
    scenario({ weight: 71.0 });
    await open(chat);
    await keySave(chat, 5);
    await expect(live(chat)).toContainText("Peso guardado: 71.5 kg · Deshacer");
    await expect(undoButton(chat)).toBeVisible();
    await expect(slider(chat)).toBeFocused();
  });

  test("metric-dials-peso/REQ-9 the toast is gone 8 s after it appeared and Deshacer is no longer offered", async ({ chat }) => {
    scenario({ weight: 71.0 });
    await openOnClock(chat);
    await slider(chat).focus();
    const saved = savedResponse(chat);
    for (let press = 0; press < 5; press++) await chat.keyboard.press("ArrowUp");
    await chat.clock.runFor(700);
    await saved;
    await toastOnClock(chat);
    await chat.clock.runFor(7_000);
    await expect(undoButton(chat)).toBeVisible();
    await chat.clock.runFor(1_500);
    await goneOnClock(chat);
    await expect(toasts(chat)).toHaveCount(0);
  });

  test("metric-dials-peso/REQ-9 the pointer on the toast pauses its timer: still shown at 20 s, gone at 23 s", async ({ chat }) => {
    scenario({ weight: 71.0 });
    await openOnClock(chat);
    await slider(chat).focus();
    const saved = savedResponse(chat);
    for (let press = 0; press < 5; press++) await chat.keyboard.press("ArrowUp");
    await chat.clock.runFor(700);
    await saved;
    await toastOnClock(chat);
    await chat.clock.runFor(5_000);
    const box = (await undoButton(chat).boundingBox())!;
    await chat.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
    await chat.clock.runFor(15_000);
    await expect(undoButton(chat)).toBeVisible();
    await chat.mouse.move(5, 5);
    await chat.clock.runFor(2_500);
    await expect(undoButton(chat)).toBeVisible();
    await chat.clock.runFor(1_000);
    await goneOnClock(chat);
  });

  test("metric-dials-peso/REQ-9 Tab reaches Deshacer and the toast stays while it has focus; the next Tab moves on, and closing it puts focus on the knob", async ({ chat }) => {
    scenario({ weight: 71.0 });
    await openOnClock(chat);
    await slider(chat).focus();
    const saved = savedResponse(chat);
    for (let press = 0; press < 5; press++) await chat.keyboard.press("ArrowUp");
    await chat.clock.runFor(700);
    await saved;
    await toastOnClock(chat);
    for (let press = 0; press < 80 && !(await undoButton(chat).evaluate((node) => node === document.activeElement)); press++) await chat.keyboard.press("Tab");
    await expect(undoButton(chat)).toBeFocused();
    await chat.clock.runFor(30_000);
    await expect(undoButton(chat)).toBeVisible();
    // Forward in document order: leaving the toast never sends focus back to where it was.
    await chat.keyboard.press("Tab");
    await expect(undoButton(chat)).not.toBeFocused();
    await expect(slider(chat)).not.toBeFocused();
    await chat.keyboard.press("Shift+Tab");
    await expect(undoButton(chat)).toBeFocused();
    const restored = chat.waitForResponse((r) => r.url().includes("weight-restore"));
    await chat.keyboard.press("Enter");
    await restored;
    await expect(slider(chat)).toBeFocused();
  });

  test("metric-dials-peso/REQ-9 known limit: Alt+T moves focus into the toasts, and leaving them returns focus once to where it was", async ({ chat }) => {
    scenario({ weight: 71.0 });
    await open(chat);
    await keySave(chat, 5);
    await expect(undoButton(chat)).toBeVisible();
    await chat.keyboard.press("Alt+T");
    // Sonner's list takes focus, then the toast itself (tabindex 0), then Deshacer.
    await chat.keyboard.press("Tab");
    await chat.keyboard.press("Tab");
    await expect(undoButton(chat)).toBeFocused();
    await chat.keyboard.press("Tab");
    await expect(undoButton(chat)).not.toBeFocused();
    // The known limit (plan "Toasts, focus and announcements"): sonner sends focus back once, to the knob that had it before Alt+T.
    await expect(slider(chat)).toBeFocused();
  });

  test("metric-dials-peso/REQ-11 REQ-21 REQ-22 Deshacer puts 80.0 back, announces it, closes the toast and glides the needle", async ({ chat }) => {
    // Disminuir 70 from 80 (65-85): saving 68 rescales to 63-73, so the way back moves the needle a long way.
    scenario({ weight: 80, weightDaysAgo: 0, goal: 70, direction: "lose" });
    await open(chat);
    await keySave(chat, 6, "PageDown");
    await expect(undoButton(chat)).toBeVisible();
    await expect(slider(chat)).toHaveAttribute("aria-valuenow", "68");
    await expect(slider(chat)).toHaveAttribute("aria-valuemin", "63");
    const from = await needleAngle(chat);
    const sampling = chat.evaluate(
      () =>
        new Promise<number[]>((resolve) => {
          const turn = document.querySelector('.nt-gauges [role="slider"] .nt-dial-turn') as HTMLElement;
          const angles: number[] = [];
          const start = performance.now();
          const tick = () => {
            const m = new DOMMatrixReadOnly(getComputedStyle(turn).transform);
            angles.push((Math.atan2(m.b, m.a) * 180) / Math.PI);
            if (performance.now() - start < 1_200) requestAnimationFrame(tick);
            else resolve(angles);
          };
          tick();
        })
    );
    const restored = chat.waitForResponse((r) => r.url().includes("weight-restore"));
    await undoButton(chat).click();
    await restored;
    await expect(slider(chat)).toHaveAttribute("aria-valuenow", "80");
    await expect(readout(chat)).toHaveText("80.0");
    expect(storedToday()).toBe("80");
    await expect(status(chat)).toHaveText("Peso, 80.0 kg");
    const angles = await sampling;
    const to = angles[angles.length - 1];
    expect(Math.abs(to - from), "the needle moved").toBeGreaterThan(1);
    const between = angles.filter((angle) => Math.abs(angle - from) > 0.3 && Math.abs(angle - to) > 0.3 && (angle - from) * (angle - to) < 0);
    expect(between.length, `glide samples: ${angles.map((a) => a.toFixed(1)).join(" ")}`).toBeGreaterThan(0);
    await expect(undoButton(chat)).toHaveCount(0);
    await chat.waitForTimeout(600);
    await expect(toasts(chat)).toHaveCount(0);
  });

  test("metric-dials-peso/REQ-11 with no weight today and 72.0 from ten days ago, Deshacer leaves no row today and the dial reads 72.0", async ({ chat }) => {
    scenario({ weight: 72.0, weightDaysAgo: 10 });
    await open(chat);
    await keySave(chat, 5, "ArrowDown");
    await expect(undoButton(chat)).toBeVisible();
    expect(todayRows()).toBe(1);
    await undoButton(chat).click();
    await expect(readout(chat)).toHaveText("72.0");
    await expect(slider(chat)).toHaveAttribute("aria-valuenow", "72");
    expect(todayRows()).toBe(0);
  });

  test("metric-dials-peso/REQ-11 with no weight ever, Deshacer returns to a dash and the needle at 50", async ({ chat }) => {
    scenario({});
    await open(chat);
    await keySave(chat, 5);
    await expect(readout(chat)).toHaveText("50.5");
    await undoButton(chat).click();
    await expect(readout(chat)).toHaveText("—");
    await expect(slider(chat)).toHaveAttribute("aria-valuenow", "50");
    expect(todayRows()).toBe(0);
  });

  test("metric-dials-peso/REQ-11 71.0, then 71.5, then 71.2: Deshacer restores 71.5", async ({ chat }) => {
    scenario({ weight: 71.0, weightDaysAgo: 0 });
    await open(chat);
    await keySave(chat, 5);
    await keySave(chat, 3, "ArrowDown");
    await expect.poll(storedToday).toBe("71.2");
    await expect(live(chat)).toContainText("Peso guardado: 71.2 kg · Deshacer");
    await expect(undoButton(chat)).toHaveCount(1);
    await undoButton(chat).click();
    await expect(readout(chat)).toHaveText("71.5");
    await expect.poll(storedToday).toBe("71.5");
  });

  test("metric-dials-peso/REQ-11 a stored 28.0 comes back as 28.0", async ({ chat }) => {
    scenario({ weight: 28.0, weightDaysAgo: 0 });
    await open(chat);
    await keySave(chat, 5);
    await expect(undoButton(chat)).toBeVisible();
    await undoButton(chat).click();
    await expect(readout(chat)).toHaveText("28.0");
    await expect.poll(storedToday).toBe("28");
  });

  test("metric-dials-peso/REQ-11 REQ-17 with 71.5 still in flight when 72.0 is saved, Deshacer restores 71.5", async ({ chat }) => {
    scenario({ weight: 71.0, weightDaysAgo: 0 });
    await open(chat);
    const puts = trackPuts(chat);
    let release: () => void = () => undefined;
    const gate = new Promise<void>((resolve) => (release = resolve));
    let held = false;
    await chat.route("**/api/daily-logs/*", async (route) => {
      if (route.request().method() === "PUT" && !held) {
        held = true;
        await gate;
      }
      await route.continue();
    });
    await slider(chat).focus();
    for (let press = 0; press < 5; press++) await chat.keyboard.press("ArrowUp");
    await expect.poll(() => puts.length).toBe(1);
    for (let press = 0; press < 5; press++) await chat.keyboard.press("ArrowUp");
    await chat.waitForTimeout(900);
    release();
    await expect.poll(() => puts.length).toBe(2);
    await expect.poll(storedToday).toBe("72");
    await expect(live(chat)).toContainText("Peso guardado: 72.0 kg · Deshacer");
    await undoButton(chat).click();
    await expect.poll(storedToday).toBe("71.5");
    await expect(readout(chat)).toHaveText("71.5");
  });

  test("metric-dials-peso/REQ-11 with no logs in the period, a save and Deshacer leave Adherencia, Calorías and Proteína as dashes", async ({ chat }) => {
    scenario({});
    await open(chat);
    const before = (await dialReadouts(chat)).slice(0, 3);
    expect(before).toEqual(["—", "—", "—"]);
    await keySave(chat, 5);
    await undoButton(chat).click();
    await expect(readout(chat)).toHaveText("—");
    expect((await dialReadouts(chat)).slice(0, 3)).toEqual(before);
  });

  test("metric-dials-peso/REQ-21 a newer save replaces the toast", async ({ chat }) => {
    scenario({ weight: 71.0 });
    await open(chat);
    await keySave(chat, 5);
    await expect(live(chat)).toContainText("Peso guardado: 71.5 kg · Deshacer");
    await keySave(chat, 3);
    await expect(live(chat)).toContainText("Peso guardado: 71.8 kg · Deshacer");
    await expect(live(chat)).not.toContainText("71.5 kg");
    await expect(undoButton(chat)).toHaveCount(1);
  });

  test.describe("a failed Deshacer", () => {
    test.use({ expectedIssues: expectIssues(/weight-restore → 500/, /Failed to load resource.*500/, /\[peso\]/) });

    test("metric-dials-peso/REQ-16 keeps 71.5, says so in place of the Deshacer toast, offers no Deshacer and logs the operation without the weights", async ({ chat }) => {
      scenario({ weight: 71.0 });
      await open(chat);
      const logged: string[] = [];
      chat.on("console", (message) => message.type() === "error" && logged.push(message.text()));
      await keySave(chat, 5);
      await expect(undoButton(chat)).toBeVisible();
      await chat.route("**/weight-restore", (route) => route.fulfill({ status: 500, body: "{}" }));
      await undoButton(chat).click();
      await expect(chat.getByText("No se pudo deshacer. Intenta de nuevo.")).toBeVisible();
      await expect(undoButton(chat)).toHaveCount(0);
      expect(storedToday()).toBe("71.5");
      await expect(readout(chat)).toHaveText("71.5");
      const peso = logged.filter((line) => line.includes("[peso]"));
      expect(peso.some((line) => line.includes("undo-weight")), `logged: ${logged.join(" | ")}`).toBe(true);
      expect(peso.join(" ")).not.toMatch(/71\.5|71\.0/);
    });
  });

  test.describe("two tabs", () => {
    test.use({ expectedIssues: expectIssues(/weight-restore → 409/, /Failed to load resource.*409/, /\[peso\]/) });

    test("metric-dials-peso/REQ-18 A saves 71.5, B saves 72.0, A's Deshacer is rejected: today stays 72.0, A catches up, B shows no error", async ({ chat, chatContext }) => {
      scenario({ weight: 71.0 });
      await open(chat);
      const other = await chatContext.newPage();
      await open(other);
      await keySave(chat, 5);
      await expect(undoButton(chat)).toBeVisible();
      await keySave(other, 10);
      await expect.poll(storedToday).toBe("72");
      const rejected = chat.waitForResponse((r) => r.url().includes("weight-restore") && r.status() === 409);
      await undoButton(chat).click();
      await rejected;
      await expect(chat.getByText("No se pudo deshacer. Intenta de nuevo.")).toBeVisible();
      await expect(undoButton(chat)).toHaveCount(0);
      expect(storedToday()).toBe("72");
      await expect(readout(chat)).toHaveText("72.0");
      await expect(other.getByText("No se pudo deshacer. Intenta de nuevo.")).toHaveCount(0);
      await expect(readout(other)).toHaveText("72.0");
    });
  });
});

/* ---------- The - / + buttons, touch, layout and focus (US1: REQ-8, REQ-13, REQ-15, REQ-19, REQ-20, REQ-22) ---------- */

const minus = (page: Page) => tileOf(page).getByRole("button", { name: "Bajar 0.1 kg", exact: true });
const plus = (page: Page) => tileOf(page).getByRole("button", { name: "Subir 0.1 kg", exact: true });
const box = async (locator: Locator) => (await locator.boundingBox())!;
const dialBoxOf = (page: Page) => tileOf(page).locator(".nt-dial-box");
/** Lets the page clock run in small steps until `check` holds: the dial's glide and sonner's timers need the clock to move. */
const untilOnClock = (page: Page, check: () => Promise<boolean>) => expect.poll(async () => (await page.clock.runFor(20), check())).toBe(true);
const valueNow = (page: Page) => attr(slider(page), "aria-valuenow");

test.describe("- / + buttons @metric-dials-peso", () => {
  test("metric-dials-peso/REQ-8 + once makes 71.1 and saves it", async ({ chat }) => {
    scenario({ weight: 71.0 });
    await open(chat);
    const puts = trackPuts(chat);
    const saved = savedResponse(chat);
    await plus(chat).click();
    await expect(readout(chat)).toHaveText("71.1");
    await expect(slider(chat)).toHaveAttribute("aria-valuenow", "71.1");
    await saved;
    expect(puts.map((put) => put.body.weight_kg)).toEqual([71.1]);
    expect(storedToday()).toBe("71.1");
    await minus(chat).click();
    await expect(readout(chat)).toHaveText("71.0");
  });

  test("metric-dials-peso/REQ-8 Enter and Space on the focused buttons give one step each", async ({ chat }) => {
    scenario({ weight: 71.0 });
    await open(chat);
    await plus(chat).focus();
    await chat.keyboard.press("Enter");
    await chat.keyboard.press("Space");
    await expect(readout(chat)).toHaveText("71.2");
    await minus(chat).focus();
    await chat.keyboard.press("Enter");
    await expect(readout(chat)).toHaveText("71.1");
  });

  test("metric-dials-peso/REQ-8 holding + for 1,050 ms goes 71.0 to 71.8 and one save follows 600 ms after the release", async ({ chat }) => {
    scenario({ weight: 71.0 });
    await openOnClock(chat);
    const puts = trackPuts(chat);
    const at = await box(plus(chat));
    await chat.mouse.move(at.x + at.width / 2, at.y + at.height / 2);
    await chat.mouse.down();
    // The press steps at once, the first repeat comes at 400 ms and then one every 100 ms: 0, 400, 500 ... 1,000 is eight steps.
    await chat.clock.runFor(399);
    await expect(readout(chat)).toHaveText("71.1");
    await chat.clock.runFor(651);
    await chat.mouse.up();
    await expect(readout(chat)).toHaveText("71.8");
    // The save follows the last step (at 1,000 ms) by 600 ms: nothing yet 500 ms after the release.
    await chat.clock.runFor(500);
    expect(puts).toEqual([]);
    await expect.poll(async () => (await chat.clock.runFor(20), puts.length)).toBe(1);
    expect(puts[0].body.weight_kg).toBe(71.8);
    await chat.clock.runFor(1_000);
    expect(puts).toHaveLength(1);
  });

  for (const side of [
    { name: "+", end: 76, other: "Bajar 0.1 kg", key: "ArrowUp", page: "PageUp", edge: "End", back: "ArrowDown" },
    { name: "-", end: 66, other: "Subir 0.1 kg", key: "ArrowDown", page: "PageDown", edge: "Home", back: "ArrowUp" }
  ]) {
    test(`metric-dials-peso/REQ-8 REQ-20 held on to ${side.end}.0 the ${side.name} button is aria-disabled and keeps focus, and nothing turns past the end`, async ({ chat }) => {
      scenario({ weight: 71.0 });
      await openOnClock(chat);
      const puts = trackPuts(chat);
      const button = side.name === "+" ? plus(chat) : minus(chat);
      const other = side.name === "+" ? minus(chat) : plus(chat);
      await expect(button).not.toHaveAttribute("aria-disabled", "true");
      const at = await box(button);
      await chat.mouse.move(at.x + at.width / 2, at.y + at.height / 2);
      await chat.mouse.down();
      // Fifty steps: the press, the one at 400 ms and 48 more, 100 ms apart (the last at 5,300 ms).
      await chat.clock.runFor(5_400);
      await chat.mouse.up();
      await expect(readout(chat)).toHaveText(`${side.end}.0`);
      await expect(button).toHaveAttribute("aria-disabled", "true");
      await expect(button).not.toHaveAttribute("disabled");
      await expect(other).not.toHaveAttribute("aria-disabled", "true");
      await expect(button).toBeFocused();
      // The limits stay while the gesture is under way: keys at the end change nothing.
      await slider(chat).focus();
      for (const key of [side.key, side.page, side.edge]) {
        await chat.keyboard.press(key);
        await untilOnClock(chat, async () => (await valueNow(chat)) === side.end);
      }
      await expect(readout(chat)).toHaveText(`${side.end}.0`);
      // A drag past the end winds the needle and returns to the end on release.
      const degrees = side.name === "+" ? 200 : -200;
      await drag(chat, degrees);
      await untilOnClock(chat, async () => (await valueNow(chat)) === side.end);
      await expect(readout(chat)).toHaveText(`${side.end}.0`);
      // One notch back and the button works again.
      await chat.keyboard.press(side.back);
      await expect(button).not.toHaveAttribute("aria-disabled", "true");
      await chat.keyboard.press(side.key);
      await expect(button).toHaveAttribute("aria-disabled", "true");
      await chat.clock.runFor(700);
      await expect.poll(async () => (await chat.clock.runFor(20), puts.length)).toBeGreaterThan(0);
      expect(puts.at(-1)!.body.weight_kg).toBe(side.end);
    });
  }

  test("metric-dials-peso/REQ-20 an activation at the limit is ignored: no step, no save", async ({ chat }) => {
    scenario({ weight: 71.0 });
    await open(chat);
    await slider(chat).focus();
    await chat.keyboard.press("End");
    await expect(plus(chat)).toHaveAttribute("aria-disabled", "true");
    const puts = trackPuts(chat);
    await plus(chat).focus();
    await chat.keyboard.press("Enter");
    await expect(plus(chat)).toBeFocused();
    await expect(readout(chat)).toHaveText("76.0");
    await chat.waitForTimeout(800);
    expect(puts.map((put) => put.body.weight_kg)).toEqual([76]);
  });

  for (const size of [{ width: 390, height: 844 }, { width: 360, height: 800 }]) {
    test(`metric-dials-peso/REQ-8 - and + are at least 44x44px at ${size.width} wide`, async ({ chat }) => {
      scenario({ weight: 71.0 });
      await open(chat, size);
      for (const button of [minus(chat), plus(chat)]) {
        const at = await box(button);
        expect(at.width).toBeGreaterThanOrEqual(44);
        expect(at.height).toBeGreaterThanOrEqual(44);
      }
    });
  }
});

test.describe("touch @metric-dials-peso", () => {
  test.use({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });

  test("metric-dials-peso/REQ-13 only the knob captures the finger: a vertical swipe on the card scrolls the page and sends nothing", async ({ chat }) => {
    scenario({ weight: 71.0 });
    await open(chat);
    const touchAction = (locator: Locator) => locator.evaluate((node) => getComputedStyle(node).touchAction);
    expect(await touchAction(slider(chat))).toBe("none");
    expect(await touchAction(card(chat))).not.toBe("none");
    expect(await touchAction(tileOf(chat))).not.toBe("none");
    const puts = trackPuts(chat);
    await tileOf(chat).getByText("Peso (kg)", { exact: true }).scrollIntoViewIfNeeded();
    const before = await chat.evaluate(() => scrollY);
    const label = await box(tileOf(chat).getByText("Peso (kg)", { exact: true }));
    const [x, y] = [label.x + label.width / 2, label.y + label.height / 2];
    const cdp = await chat.context().newCDPSession(chat);
    await cdp.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{ x, y }] });
    for (let step = 1; step <= 12; step++) {
      await cdp.send("Input.dispatchTouchEvent", { type: "touchMove", touchPoints: [{ x, y: y - step * 15 }] });
      await chat.waitForTimeout(16);
    }
    await cdp.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
    await expect.poll(() => chat.evaluate(() => scrollY)).toBeGreaterThan(before);
    await chat.waitForTimeout(700);
    expect(puts).toEqual([]);
    await expect(readout(chat)).toHaveText("71.0");
  });
});

/* Focus ring: the card's rule draws a 3px box-shadow; its colour is composited over the tile to measure it. */
async function ringOf(target: Locator, page: Page, tile: Locator) {
  const shadow = await target.evaluate((node) => getComputedStyle(node).boxShadow);
  const colour = shadow.match(/(?:rgba?|color)\([^)]*\)/)?.[0];
  expect(colour, `a focus ring on the element (box-shadow: ${shadow})`).toBeTruthy();
  const [ring, ground] = [await toRgb(page, colour!), await effectiveBackground(tile)];
  const mixed = [0, 1, 2].map((i) => Math.round(ring[i]! * ring[3] + ground[i]! * (1 - ring[3]))) as [number, number, number];
  const spread = Number(shadow.match(/(\d+(?:\.\d+)?)px\s*$/)?.[1] ?? 0);
  return { ratio: contrast([...mixed, 1], ground), spread };
}

test.describe("focus and layout @metric-dials-peso", () => {
  test("metric-dials-peso/REQ-19 Tab goes from the period tabs to Bajar, the Peso knob, then Subir, at 1280 and 390 wide", async ({ chat }) => {
    scenario({ weight: 71.0 });
    for (const size of [{ width: 1280, height: 800 }, { width: 390, height: 844 }]) {
      await open(chat, size);
      await card(chat).getByRole("tab", { selected: true }).focus();
      await chat.keyboard.press("Tab");
      await expect(minus(chat), `Bajar at ${size.width}`).toBeFocused();
      await chat.keyboard.press("Tab");
      await expect(slider(chat), `knob at ${size.width}`).toBeFocused();
      await chat.keyboard.press("Tab");
      await expect(plus(chat), `Subir at ${size.width}`).toBeFocused();
    }
  });

  for (const theme of ["light", "dark"] as Theme[]) {
    test(`metric-dials-peso/REQ-19 the focus indicator of -, the knob and + is at least 3:1 against the tile and inside it, ${theme} theme`, async ({ chat }) => {
      scenario({ weight: 71.0 });
      await seedTheme(chat, theme);
      for (const size of [{ width: 1280, height: 800 }, { width: 390, height: 844 }]) {
        await open(chat, size);
        const tile = tileOf(chat);
        await card(chat).getByRole("tab", { selected: true }).focus();
        for (const [name, target] of [["Bajar", minus(chat)], ["knob", slider(chat)], ["Subir", plus(chat)]] as const) {
          await chat.keyboard.press("Tab");
          await expect(target).toBeFocused();
          const { ratio, spread } = await ringOf(target, chat, tile);
          expect(ratio, `${name} ring contrast at ${size.width}, ${theme}`).toBeGreaterThanOrEqual(3);
          const [t, at] = [await box(tile), await box(target)];
          expect(at.x - spread, `${name} ring inside the tile (left) at ${size.width}`).toBeGreaterThanOrEqual(t.x);
          expect(at.x + at.width + spread, `${name} ring inside the tile (right) at ${size.width}`).toBeLessThanOrEqual(t.x + t.width);
          expect(at.y - spread, `${name} ring inside the tile (top) at ${size.width}`).toBeGreaterThanOrEqual(t.y);
          expect(at.y + at.height + spread, `${name} ring inside the tile (bottom) at ${size.width}`).toBeLessThanOrEqual(t.y + t.height);
        }
      }
    });
  }

  test("metric-dials-peso/REQ-19 wide: - lies left of the dial and + right of it, level with it, and the dial stays centred in the tile", async ({ chat }) => {
    scenario({ weight: 71.0 });
    for (const size of [{ width: 1280, height: 800 }, { width: 938, height: 780 }]) {
      await open(chat, size);
      const [m, p, dial, tile] = [await box(minus(chat)), await box(plus(chat)), await box(dialBoxOf(chat)), await box(tileOf(chat))];
      const at = `${size.width}`;
      expect(m.x + m.width, `- left of the dial at ${at}`).toBeLessThanOrEqual(dial.x);
      expect(p.x, `+ right of the dial at ${at}`).toBeGreaterThanOrEqual(dial.x + dial.width);
      for (const button of [m, p]) expect(Math.min(button.y + button.height, dial.y + dial.height) - Math.max(button.y, dial.y), `level with the dial at ${at}`).toBeGreaterThan(0);
      expect(Math.abs(dial.x + dial.width / 2 - (tile.x + tile.width / 2)), `dial centred at ${at}`).toBeLessThanOrEqual(2);
    }
  });

  test("metric-dials-peso/REQ-19 compact: - and + lie below the dial, - left of +, each 44x44px", async ({ chat }) => {
    scenario({ weight: 71.0 });
    for (const size of [{ width: 390, height: 844 }, { width: 360, height: 800 }]) {
      await open(chat, size);
      const [m, p, dial] = [await box(minus(chat)), await box(plus(chat)), await box(dialBoxOf(chat))];
      const at = `${size.width}`;
      expect(m.y, `- below the dial at ${at}`).toBeGreaterThanOrEqual(dial.y + dial.height);
      expect(p.y, `+ below the dial at ${at}`).toBeGreaterThanOrEqual(dial.y + dial.height);
      expect(m.x + m.width, `- left of + at ${at}`).toBeLessThanOrEqual(p.x);
      for (const button of [m, p]) {
        expect(Math.abs(button.width - 44), `width at ${at}`).toBeLessThanOrEqual(0.5);
        expect(Math.abs(button.height - 44), `height at ${at}`).toBeLessThanOrEqual(0.5);
      }
    }
  });

  const dialWidths = (page: Page) => card(page).locator(".nt-gauges .nt-dial-box").evaluateAll((nodes) => nodes.map((node) => node.getBoundingClientRect().width));
  const noScroll = (page: Page) => page.evaluate(() => ({ vertical: document.documentElement.scrollHeight - innerHeight, horizontal: document.documentElement.scrollWidth - innerWidth }));
  const columnsAndRows = (page: Page) =>
    card(page).locator(".nt-gauges > *").evaluateAll((nodes) => {
      const rects = nodes.map((node) => node.getBoundingClientRect());
      return { count: nodes.length, columns: new Set(rects.map((rect) => Math.round(rect.x))).size, rows: new Set(rects.map((rect) => Math.round(rect.y))).size };
    });
  const clipped = (page: Page) =>
    card(page).locator(".nt-gauges > *, .nt-metrics").evaluateAll((nodes) =>
      nodes.filter((node) => node.scrollHeight > node.clientHeight + 1 || node.scrollWidth > node.clientWidth + 1).map((node) => `${node.className}: ${node.scrollWidth}x${node.scrollHeight} > ${node.clientWidth}x${node.clientHeight}`)
    );

  test("metric-dials-peso/REQ-15 at the five window sizes the page does not scroll, nothing is clipped and the four dials are equal", async ({ chat }) => {
    scenario({ weight: 71.0 });
    for (const size of [{ width: 1440, height: 900 }, { width: 1440, height: 780 }, { width: 1280, height: 768 }, { width: 1920, height: 1080 }, { width: 1920, height: 800 }]) {
      await open(chat, size);
      const at = `${size.width}x${size.height}`;
      const scroll = await noScroll(chat);
      expect(scroll.vertical, `vertical page scroll at ${at}`).toBeLessThanOrEqual(0);
      expect(scroll.horizontal, `horizontal page scroll at ${at}`).toBeLessThanOrEqual(0);
      expect(await clipped(chat), `clipped at ${at}`).toEqual([]);
      const widths = await dialWidths(chat);
      expect(widths).toHaveLength(4);
      expect(Math.max(...widths) - Math.min(...widths), `dial widths ${widths} at ${at}`).toBeLessThanOrEqual(1);
    }
  });

  test("metric-dials-peso/REQ-15 390 and 937 are 2x2, 938 is four across, with no tile scrolling or clipping and equal dials", async ({ chat }) => {
    scenario({ weight: 71.0 });
    for (const [size, layout] of [
      [{ width: 390, height: 844 }, { count: 4, columns: 2, rows: 2 }],
      [{ width: 937, height: 800 }, { count: 4, columns: 2, rows: 2 }],
      [{ width: 938, height: 780 }, { count: 4, columns: 4, rows: 1 }]
    ] as const) {
      await open(chat, size);
      const at = `${size.width}`;
      expect(await columnsAndRows(chat), `tile grid at ${at}`).toEqual(layout);
      expect(await clipped(chat), `clipped at ${at}`).toEqual([]);
      expect((await noScroll(chat)).horizontal, `horizontal page scroll at ${at}`).toBeLessThanOrEqual(0);
      const widths = await dialWidths(chat);
      expect(Math.max(...widths) - Math.min(...widths), `dial widths ${widths} at ${at}`).toBeLessThanOrEqual(1);
    }
  });

  test("metric-dials-peso/REQ-15 at 360 with 150.0 the readout shows in full and readout, buttons and line do not overlap", async ({ chat }) => {
    scenario({ weight: 150.0 });
    await open(chat, { width: 360, height: 800 });
    await expect(readout(chat)).toHaveText("150.0");
    const digits = tileOf(chat).locator(".nt-dial-readout .nt-dial-digits");
    expect(await digits.evaluate((node) => node.scrollWidth <= node.clientWidth + 1)).toBe(true);
    const parts = {
      readout: await box(digits),
      minus: await box(minus(chat)),
      plus: await box(plus(chat)),
      line: await box(tileOf(chat).locator(".nt-dial-line")),
      label: await box(tileOf(chat).locator(".nt-gauge-label"))
    };
    expect(Math.abs(parts.minus.width - 44)).toBeLessThanOrEqual(0.5);
    expect(Math.abs(parts.plus.width - 44)).toBeLessThanOrEqual(0.5);
    const names = Object.keys(parts) as (keyof typeof parts)[];
    for (const [i, a] of names.entries()) {
      for (const b of names.slice(i + 1)) {
        const [r, s] = [parts[a], parts[b]];
        const apart = r.x + r.width <= s.x + 0.5 || s.x + s.width <= r.x + 0.5 || r.y + r.height <= s.y + 0.5 || s.y + s.height <= r.y + 0.5;
        expect(apart, `${a} and ${b} overlap`).toBe(true);
      }
    }
    expect(await clipped(chat)).toEqual([]);
  });

  test("metric-dials-peso/REQ-15 720x450 and 844x390 reflow to the compact grid with no horizontal scroll", async ({ chat }) => {
    scenario({ weight: 71.0 });
    for (const size of [{ width: 720, height: 450 }, { width: 844, height: 390 }]) {
      await open(chat, size);
      const at = `${size.width}x${size.height}`;
      expect(await columnsAndRows(chat), `tile grid at ${at}`).toEqual({ count: 4, columns: 2, rows: 2 });
      expect((await noScroll(chat)).horizontal, `horizontal page scroll at ${at}`).toBeLessThanOrEqual(0);
      const [m, dial] = [await box(minus(chat)), await box(dialBoxOf(chat))];
      expect(m.y, `compact placement at ${at}`).toBeGreaterThanOrEqual(dial.y + dial.height);
    }
  });
});

test.describe("glide @metric-dials-peso", () => {
  /** The needle's angle sampled every frame for `ms`, started before the action that moves it. */
  const sample = (page: Page, ms: number) =>
    page.evaluate(
      (duration) =>
        new Promise<number[]>((resolve) => {
          const turn = document.querySelector('.nt-gauges [role="slider"] .nt-dial-turn') as HTMLElement;
          const angles: number[] = [];
          const start = performance.now();
          const tick = () => {
            const m = new DOMMatrixReadOnly(getComputedStyle(turn).transform);
            angles.push((Math.atan2(m.b, m.a) * 180) / Math.PI);
            if (performance.now() - start < duration) requestAnimationFrame(tick);
            else resolve(angles);
          };
          tick();
        }),
      ms
    );

  test("metric-dials-peso/REQ-22 W 80, Disminuir 70, save 68: the needle glides to the rescaled place, final after 2 s", async ({ chat }) => {
    scenario({ weight: 80, weightDaysAgo: 0, goal: 70, direction: "lose" });
    await open(chat);
    await slider(chat).focus();
    const from = await needleAngle(chat);
    const sampling = sample(chat, 2_000);
    const saved = savedResponse(chat);
    for (let press = 0; press < 12; press++) await chat.keyboard.press("PageDown");
    await saved;
    const angles = await sampling;
    const to = await needleAngle(chat);
    expect(Math.abs(to - from), "the needle moved").toBeGreaterThan(1);
    // Strictly between the angle before the rescale and the final one at some frame, and never jumping past the final angle in one frame.
    const middle = angles.filter((angle) => Math.abs(angle - to) > 0.3 && Math.abs(angle - angles[0]) > 0.3 && (angle - angles[0]) * (angle - to) < 0);
    expect(middle.length, `glide samples: ${angles.map((a) => a.toFixed(1)).join(" ")}`).toBeGreaterThan(0);
  });

  test.describe("reduced motion", () => {
    test.use({ reducedMotion: "reduce" });
    test("metric-dials-peso/REQ-22 the needle is final after one frame", async ({ chat }) => {
      scenario({ weight: 71.0 });
      await open(chat);
      const from = await needleAngle(chat);
      await plus(chat).click();
      await chat.evaluate(() => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))));
      const to = await needleAngle(chat);
      expect(Math.abs(to - from)).toBeGreaterThan(0.5);
      await expect(slider(chat)).toHaveAttribute("aria-valuenow", "71.1");
      const settled = await needleAngle(chat);
      expect(Math.abs(settled - to)).toBeLessThan(0.01);
    });
  });

  test.describe("a failed save", () => {
    test.use({ expectedIssues: expectIssues(/PUT \/api\/daily-logs\/.* → 500/, /Failed to load resource.*500/, /\[peso\]/) });
    test("metric-dials-peso/REQ-22 the needle glides back after a failed save", async ({ chat }) => {
      scenario({ weight: 71.0 });
      await chat.route("**/api/daily-logs/*", (route) => (route.request().method() === "PUT" ? route.fulfill({ status: 500, body: "{}" }) : route.continue()));
      await open(chat);
      await slider(chat).focus();
      const from = await needleAngle(chat);
      const failed = chat.waitForResponse((r) => r.url().includes("/api/daily-logs/") && r.request().method() === "PUT" && r.status() === 500);
      const sampling = sample(chat, 2_500);
      for (let press = 0; press < 20; press++) await chat.keyboard.press("ArrowUp");
      await failed;
      const angles = await sampling;
      const peak = angles.reduce((far, angle, index) => (Math.abs(angle - from) > Math.abs(angles[far] - from) ? index : far), 0);
      expect(Math.abs(angles[peak] - from), "the needle moved before the failure").toBeGreaterThan(1);
      const back = angles.slice(peak + 1).filter((angle) => (angle - angles[peak]) * (angle - from) < 0 && Math.abs(angle - from) > 0.3);
      expect(back.length, `glide back: ${angles.map((a) => a.toFixed(1)).join(" ")}`).toBeGreaterThan(0);
      expect(Math.abs((await needleAngle(chat)) - from), "back where it started").toBeLessThan(0.5);
      await expect(readout(chat)).toHaveText("71.0");
    });
  });
});

/* ---------- Overlapping saves, two tabs, leaving (US1: REQ-9, REQ-17, REQ-18) ---------- */

const saveFailed = (page: Page) => page.getByText("No se pudo guardar tu peso. Intenta de nuevo.");
const chefLink = (page: Page) => page.getByRole("link", { name: /Chef's selection/ });

/**
 * Holds the first weight PUT, turns to 72.0 meanwhile (the first save is 71.5), then lets the first finish as `first` says;
 * the second (which only starts then, one request at a time) ends as `second` says. Returns what the dial showed on the way.
 */
async function overlap(page: Page, first: "ok" | "fail", second: "ok" | "fail") {
  const outcome = { ok: (route: Route) => route.continue(), fail: (route: Route) => route.fulfill({ status: 500, body: "{}" }) };
  let release!: () => void;
  const gate = new Promise<void>((resolve) => (release = resolve));
  let sent = 0;
  await page.route("**/api/daily-logs/*", async (route) => {
    if (route.request().method() !== "PUT") return route.continue();
    if (++sent === 1) {
      await gate;
      return outcome[first](route);
    }
    return outcome[second](route);
  });
  await slider(page).focus();
  const firstSent = page.waitForRequest((r) => r.method() === "PUT" && r.url().includes("/api/daily-logs/"));
  for (let press = 0; press < 5; press++) await page.keyboard.press("ArrowUp");
  await firstSent;
  for (let press = 0; press < 5; press++) await page.keyboard.press("ArrowUp");
  // The dial follows the turn while the first save is still in flight.
  await expect(readout(page)).toHaveText("72.0");
  await page.waitForTimeout(800);
  await expect(readout(page)).toHaveText("72.0");
  expect(sent, "the later turn waits for the first request").toBe(1);
  release();
}

test.describe("overlapping saves @metric-dials-peso", () => {
  test("metric-dials-peso/REQ-17 both saves succeed: the dial shows 72.0 throughout and 72.0 is stored in one row", async ({ chat }) => {
    scenario({ weight: 71.0 });
    await open(chat);
    await overlap(chat, "ok", "ok");
    await expect.poll(storedToday).toBe("72");
    await expect(readout(chat)).toHaveText("72.0");
    expect(todayRows()).toBe(1);
    expect(await saveFailed(chat).count(), "no error toast").toBe(0);
  });

  test.describe("a failure", () => {
    test.use({ expectedIssues: expectIssues(/PUT \/api\/daily-logs\/.* → 500/, /Failed to load resource.*500/, /\[peso\]/) });

    test("metric-dials-peso/REQ-17 the first fails and the second succeeds: the dial stays 72.0, 72.0 is stored and the error shows", async ({ chat }) => {
      scenario({ weight: 71.0 });
      await open(chat);
      await overlap(chat, "fail", "ok");
      await expect.poll(storedToday).toBe("72");
      await expect(readout(chat)).toHaveText("72.0");
      await expect(saveFailed(chat)).toBeVisible();
    });

    test("metric-dials-peso/REQ-17 the first succeeds and the second fails: the dial returns to 71.5, 71.5 is stored and the error shows", async ({ chat }) => {
      scenario({ weight: 71.0 });
      await open(chat);
      await overlap(chat, "ok", "fail");
      await expect(saveFailed(chat)).toBeVisible();
      await expect(readout(chat)).toHaveText("71.5");
      expect(storedToday()).toBe("71.5");
    });
  });

  test.describe("two failures", () => {
    // Two failed requests: the list is a multiset, so every pattern is declared twice.
    test.use({ expectedIssues: expectIssues(/PUT \/api\/daily-logs\/.* → 500/, /PUT \/api\/daily-logs\/.* → 500/, /Failed to load resource.*500/, /Failed to load resource.*500/, /\[peso\]/, /\[peso\]/) });

    test("metric-dials-peso/REQ-17 both fail: the dial returns to 71.0, nothing is stored and the error shows", async ({ chat }) => {
      scenario({ weight: 71.0 });
      await open(chat);
      await overlap(chat, "fail", "fail");
      await expect(saveFailed(chat)).toBeVisible();
      await expect(readout(chat)).toHaveText("71.0");
      expect(todayRows()).toBe(0);
    });
  });

  test("metric-dials-peso/REQ-18 two tabs: A saves 71.5, then B saves 72.0; 72.0 is stored, A shows 71.5 until it reloads, then 72.0, with no error in either", async ({ chat, chatContext }) => {
    scenario({ weight: 71.0 });
    await open(chat);
    const other = await chatContext.newPage();
    await open(other);
    await keySave(chat, 5);
    await expect.poll(storedToday).toBe("71.5");
    await expect(chat.getByText("Peso guardado: 71.5 kg")).toBeVisible();
    await chat.waitForTimeout(500);
    // Not retried: a toast that shows and then expires must still fail this.
    expect(await chat.getByText(/No se pudo/).count(), "no error in tab A").toBe(0);
    await keySave(other, 10);
    await expect.poll(storedToday).toBe("72");
    await expect(other.getByText("Peso guardado: 72.0 kg")).toBeVisible();
    await other.waitForTimeout(500);
    expect(await other.getByText(/No se pudo/).count(), "no error in tab B").toBe(0);
    await expect(readout(chat)).toHaveText("71.5");
    await expect(readout(other)).toHaveText("72.0");
    await open(chat);
    await expect(readout(chat)).toHaveText("72.0");
  });
});

test.describe("leaving the page @metric-dials-peso", () => {
  test("metric-dials-peso/REQ-9 ArrowUp, then another app page 200 ms later: the PUT goes out at once, before the 600 ms pause ends", async ({ chat }) => {
    scenario({ weight: 71.0 });
    await openOnClock(chat);
    const puts = trackPuts(chat);
    await slider(chat).focus();
    await chat.keyboard.press("ArrowUp");
    await chat.clock.runFor(200);
    await chefLink(chat).click();
    await expect.poll(() => puts.length).toBe(1);
    expect(puts[0].body).toEqual({ weight_kg: 71.1 });
    await expect.poll(storedToday).toBe("71.1");
  });

  test("metric-dials-peso/REQ-9 leaving during a coast sends the value the needle is heading to", async ({ chat }) => {
    scenario({ weight: 71.0 });
    await openOnClock(chat);
    const puts = trackPuts(chat);
    // A fast release: the needle coasts, and the clock is paused, so it is still coasting when the page is left.
    await drag(chat, degreesFor(2, 10), { hold: false });
    await chefLink(chat).click();
    await expect.poll(() => puts.length).toBe(1);
    const sent = puts[0].body.weight_kg as number;
    expect(sent).toBeGreaterThan(71.0);
    expect(Math.round(sent * 10)).toBe(sent * 10);
  });

  test.describe("a failed flush", () => {
    test.use({ expectedIssues: expectIssues(/PUT \/api\/daily-logs\/.* → 500/, /Failed to load resource.*500/, /\[peso\]/) });

    test("metric-dials-peso/REQ-9 shows no toast and logs flush-weight without the value", async ({ chat }) => {
      scenario({ weight: 71.0 });
      await openOnClock(chat);
      const logged: string[] = [];
      chat.on("console", (message) => message.type() === "error" && logged.push(message.text()));
      await chat.route("**/api/daily-logs/*", (route) => (route.request().method() === "PUT" ? route.fulfill({ status: 500, body: "{}" }) : route.continue()));
      await slider(chat).focus();
      await chat.keyboard.press("ArrowUp");
      await chefLink(chat).click();
      await expect.poll(() => logged.some((line) => line.includes("[peso]"))).toBe(true);
      const peso = logged.filter((line) => line.includes("[peso]"));
      expect(peso.some((line) => line.includes("flush-weight")), `logged: ${logged.join(" | ")}`).toBe(true);
      expect(peso.join(" ")).not.toMatch(/71\.1|71\.0/);
      // The page clock is paused: let sonner's timers run, then look once (a toast that shows and expires must still fail).
      await chat.clock.runFor(500);
      expect(await saveFailed(chat).count(), "no error toast").toBe(0);
    });
  });
});

/* ---------- The goal as the assistant counts it (US2: REQ-26) ---------- */

/** One row per case of the card and the assistant agreeing: the logs and goal, and what "Mi peso" answers. */
const GOAL_AGREEMENT = {
  farFromTheGoal: { seed: () => scenarioOf([60, 80], 70, "lose"), card: "Meta 70 kg · faltan 10 kg", answer: "Te faltan 10 kg para tu meta de 70 kg." },
  gained: { seed: () => scenarioOf([81], 80, "gain"), card: "Meta alcanzada · Fijar nueva meta", answer: "¡Ya alcanzaste tu meta de 80 kg!" },
  noGoal: { seed: () => scenario({ weight: 74.5 }), card: "Sin meta", answer: "No has fijado meta de peso." },
  roundsDownToTheGoal: { seed: () => scenarioOf([70.04], 70, "lose"), card: "Meta alcanzada · Fijar nueva meta", answer: "¡Ya alcanzaste tu meta de 70 kg!" },
  roundsUpPastTheGoal: { seed: () => scenarioOf([70.06], 70, "lose"), card: "Meta 70 kg · faltan 0.1 kg", answer: "Te faltan 0.1 kg para tu meta de 70 kg." }
};
/** `weights` in the order logged, the last one yesterday, with the goal and its history row. */
function scenarioOf(weights: number[], goal: number, direction: "gain" | "lose") {
  scenario({ goal, direction });
  seedLogs(weights.map((weight_kg, index) => ({ date: daysAgo((weights.length - 1 - index) * 9 + 1), weight_kg })));
}

test.describe("assistant @metric-dials-peso", () => {
  for (const [name, { seed, answer }] of Object.entries(GOAL_AGREEMENT)) {
    test(`${name === "farFromTheGoal" ? "@smoke " : ""}metric-dials-peso/REQ-26 "Mi peso" answers "${answer}"`, async ({ chatContext }) => {
      seed();
      const { status, body } = await ask(chatContext.request, "Mi peso");
      expect(status).toBe(200);
      expect(body.answer).toContain(answer);
    });
  }
});

/* ---------- The goal mark and the Peso line (US2: REQ-15, REQ-23 to REQ-27) ---------- */

const line = (page: Page) => tileOf(page).locator(".nt-dial-line");
const mark = (page: Page) => tileOf(page).locator(".nt-dial-mark");
const lineLink = (page: Page, name: "Sin meta" | "Fijar nueva meta") => line(page).getByRole("link", { name, exact: true });
/** The mark's angle round the dial, in degrees clockwise from 12 o'clock. */
async function markAngle(page: Page) {
  const [dial, at] = [await box(dialBoxOf(page)), await box(mark(page))];
  return (Math.atan2(at.x + at.width / 2 - (dial.x + dial.width / 2), -(at.y + at.height / 2 - (dial.y + dial.height / 2))) * 180) / Math.PI;
}
type Box = { x: number; y: number; width: number; height: number };
const apart = (r: Box, s: Box) => r.x + r.width <= s.x + 0.5 || s.x + s.width <= r.x + 0.5 || r.y + r.height <= s.y + 0.5 || s.y + s.height <= r.y + 0.5;
/** Where 70 sits on a dial of 270 degrees that starts at -135. */
const angleOf = (value: number, min: number, max: number) => -135 + ((value - min) / (max - min)) * 270;

test.describe("Peso goal @metric-dials-peso", () => {
  test("@smoke metric-dials-peso/REQ-23 W 74.5, Disminuir 70: one mark at 70 on the 65 to 79.5 scale", async ({ chat }) => {
    scenario({ weight: 74.5, goal: 70, direction: "lose" });
    await open(chat);
    await expect(mark(chat)).toHaveCount(1);
    expect(Math.abs((await markAngle(chat)) - angleOf(70, 65, 79.5))).toBeLessThanOrEqual(2);
    // The other three dials never carry a mark.
    await expect(card(chat).locator(".nt-dial-mark")).toHaveCount(1);
  });

  test("metric-dials-peso/REQ-27 the mark is big enough to find at 1280x768", async ({ chat }) => {
    scenario({ weight: 74.5, goal: 70, direction: "lose" });
    await open(chat, { width: 1280, height: 768 });
    const at = await box(mark(chat));
    expect(Math.hypot(at.width, at.height)).toBeGreaterThanOrEqual(9);
  });

  test("metric-dials-peso/REQ-23 no mark without a goal or with the goal outside the scale; at its end it sits there, apart from the end labels", async ({ chat }) => {
    scenario({ weight: 74.5 });
    await open(chat);
    await expect(mark(chat)).toHaveCount(0);
    scenario({ weight: 60, goal: 70, direction: "lose" }); // 55 to 65
    await open(chat);
    await expect(slider(chat)).toHaveAttribute("aria-valuemax", "65");
    await expect(mark(chat)).toHaveCount(0);
    scenario({ weight: 65, goal: 70, direction: "lose" }); // 60 to 70
    await open(chat, { width: 1920, height: 1080 });
    await expect(mark(chat)).toHaveCount(1);
    expect(Math.abs((await markAngle(chat)) - 135)).toBeLessThanOrEqual(2);
    const labels = tileOf(chat).locator(".nt-dial-end");
    await expect(labels).toHaveCount(2);
    const at = await box(mark(chat));
    for (const label of await labels.all()) expect(apart(at, await box(label)), "the mark over an end label").toBe(true);
  });

  for (const theme of ["light", "dark"] as Theme[]) {
    test(`metric-dials-peso/REQ-27 the mark is a filled shape unlike the ticks, at least 3:1, and the links are underlined, ${theme} theme`, async ({ chat }, testInfo) => {
      scenario({ weight: 74.5, goal: 70, direction: "lose" });
      await seedTheme(chat, theme);
      await open(chat);
      const paint = await mark(chat).evaluate((node) => ({ tag: node.tagName, fill: getComputedStyle(node).fill }));
      expect(paint.tag).toBe("path");
      expect(paint.fill).not.toBe("none");
      expect(contrast(await toRgb(chat, paint.fill), await effectiveBackground(tileOf(chat)))).toBeGreaterThanOrEqual(3);
      // The line says the goal in words, mark or no mark.
      await expect(line(chat)).toHaveText("Meta 70 kg · faltan 4.5 kg");
      await tileOf(chat).evaluate((node) => ((node as HTMLElement).style.filter = "grayscale(1)"));
      await tileOf(chat).screenshot({ path: testInfo.outputPath(`peso-goal-greyscale-${theme}.png`) });

      for (const [data, name] of [[{}, "Sin meta"], [{ weight: 68, goal: 70, direction: "lose" }, "Fijar nueva meta"]] as const) {
        clearGoalRows();
        setGoals({ weight: null });
        scenario(data as Scenario);
        await open(chat);
        const link = lineLink(chat, name);
        const style = await link.evaluate((node) => ({ decoration: getComputedStyle(node).textDecorationLine, color: getComputedStyle(node).color }));
        expect(style.decoration, name).toContain("underline");
        expect(contrast(await toRgb(chat, style.color), await effectiveBackground(tileOf(chat))), `${name} text contrast`).toBeGreaterThanOrEqual(4.5);
      }
    });
  }

  for (const [name, data, text, shown] of [
    ["Disminuir 70 from 74.5", { weight: 74.5, goal: 70, direction: "lose" }, "Meta 70 kg · faltan 4.5 kg", "74.5"],
    ["Disminuir 70 from 80", { weight: 80, goal: 70, direction: "lose" }, "Meta 70 kg · faltan 10 kg", "80.0"],
    ["Disminuir 70.5 from 75", { weight: 75, goal: 70.5, direction: "lose" }, "Meta 70.5 kg · faltan 4.5 kg", "75.0"],
    ["Aumentar 80 from 79.9", { weight: 79.9, goal: 80, direction: "gain" }, "Meta 80 kg · faltan 0.1 kg", "79.9"],
    ["Disminuir 70 at 70.0", { weight: 70, goal: 70, direction: "lose" }, "Meta alcanzada · Fijar nueva meta", "70.0"],
    ["Disminuir 70 at 68.0", { weight: 68, goal: 70, direction: "lose" }, "Meta alcanzada · Fijar nueva meta", "68.0"],
    ["Aumentar 80 at 80.0", { weight: 80, goal: 80, direction: "gain" }, "Meta alcanzada · Fijar nueva meta", "80.0"],
    ["Aumentar 80 at 81.0", { weight: 81, goal: 80, direction: "gain" }, "Meta alcanzada · Fijar nueva meta", "81.0"],
    ["a stored 70.04", { weight: 70.04, goal: 70, direction: "lose" }, "Meta alcanzada · Fijar nueva meta", "70.0"],
    ["a stored 70.06", { weight: 70.06, goal: 70, direction: "lose" }, "Meta 70 kg · faltan 0.1 kg", "70.1"],
    ["a goal with no weight", { goal: 70, direction: "lose" }, "Meta 70 kg", "—"],
    ["no goal", { weight: 74.5 }, "Sin meta", "74.5"]
  ] as const) {
    test(`${name === "Disminuir 70 from 74.5" ? "@smoke " : ""}metric-dials-peso/REQ-24 ${name} reads "${text}"`, async ({ chat }) => {
      scenario(data as Scenario);
      await open(chat);
      await expect(line(chat)).toHaveText(text);
      await expect(readout(chat)).toHaveText(shown);
    });
  }

  test("metric-dials-peso/REQ-24 the line follows the saved weight, not the turning one", async ({ chat }) => {
    scenario({ weight: 74.5, goal: 70, direction: "lose" });
    await openOnClock(chat);
    await slider(chat).focus();
    const saved = savedResponse(chat);
    for (let press = 0; press < 5; press++) await chat.keyboard.press("ArrowDown");
    await expect(slider(chat)).toHaveAttribute("aria-valuenow", "74");
    await chat.clock.runFor(500);
    await expect(line(chat)).toHaveText("Meta 70 kg · faltan 4.5 kg");
    await chat.clock.runFor(200);
    await saved;
    await untilOnClock(chat, async () => (await line(chat).textContent()) === "Meta 70 kg · faltan 4 kg");
  });

  for (const size of [{ width: 1440, height: 900 }, { width: 360, height: 800 }]) {
    test(`metric-dials-peso/REQ-24 'Sin meta' and 'Fijar nueva meta' open Configuración with 'Meta de peso' in view, ${size.width} wide`, async ({ chat }) => {
      for (const [data, name] of [[{ weight: 74.5 }, "Sin meta"], [{ weight: 68, goal: 70, direction: "lose" }, "Fijar nueva meta"]] as const) {
        scenario(data as Scenario);
        await open(chat, size);
        await lineLink(chat, name).click();
        await expect(chat).toHaveURL(/\/settings#meta-de-peso$/);
        await expect(chat.getByRole("heading", { name: "Meta de peso" })).toBeInViewport();
        await chat.waitForLoadState("networkidle");
      }
    });
  }

  for (const theme of ["light", "dark"] as Theme[]) {
    test(`metric-dials-peso/REQ-27 Tab after Subir reaches the link, with a focus indicator of 3:1 inside the tile, ${theme} theme`, async ({ chat }) => {
      scenario({ weight: 68, goal: 70, direction: "lose" });
      await seedTheme(chat, theme);
      for (const size of [{ width: 1280, height: 800 }, { width: 390, height: 844 }]) {
        await open(chat, size);
        await plus(chat).focus();
        await chat.keyboard.press("Tab");
        const link = lineLink(chat, "Fijar nueva meta");
        await expect(link).toBeFocused();
        const tile = tileOf(chat);
        const { ratio, spread } = await ringOf(link, chat, tile);
        expect(ratio, `link ring contrast at ${size.width}, ${theme}`).toBeGreaterThanOrEqual(3);
        const [t, at] = [await box(tile), await box(link)];
        expect(at.x - spread).toBeGreaterThanOrEqual(t.x);
        expect(at.x + at.width + spread).toBeLessThanOrEqual(t.x + t.width);
        expect(at.y - spread).toBeGreaterThanOrEqual(t.y);
        expect(at.y + at.height + spread).toBeLessThanOrEqual(t.y + t.height);
      }
    });
  }

  for (const [name, { seed, card: text }] of Object.entries(GOAL_AGREEMENT)) {
    test(`metric-dials-peso/REQ-26 the card agrees with the assistant, ${name}: "${text}"`, async ({ chat }) => {
      seed();
      await open(chat);
      await expect(line(chat)).toHaveText(text);
    });
  }

  test("metric-dials-peso/REQ-25 reaching the goal changes nothing: the goal and its history stay, and no % shows", async ({ chat }) => {
    scenario({ weight: 70.2, goal: 70, direction: "lose" });
    const rows = goalRows();
    await open(chat);
    await keySave(chat, 4, "ArrowDown");
    await expect.poll(storedToday).toBe("69.8");
    await expect(line(chat)).toHaveText("Meta alcanzada · Fijar nueva meta");
    expect(sql(`select weight_goal_kg from users where id = ${lit(chatUserId())}`)).toBe("70");
    expect(goalRows()).toEqual(rows);
    await expect(tileOf(chat)).not.toContainText("%");
  });

  test("metric-dials-peso/REQ-15 at 360, 'Meta 149.9 kg · faltan 119.9 kg' shows in full, apart from the readout, the buttons and the label", async ({ chat }) => {
    scenario({ weight: 30, goal: 149.9, direction: "gain" });
    await open(chat, { width: 360, height: 800 });
    await expect(line(chat)).toHaveText("Meta 149.9 kg · faltan 119.9 kg");
    expect(await line(chat).evaluate((node) => node.scrollWidth <= node.clientWidth + 1 && node.scrollHeight <= node.clientHeight + 1)).toBe(true);
    const [tile, at] = [await box(tileOf(chat)), await box(line(chat))];
    for (const part of await line(chat).locator("span").all()) {
      const piece = await box(part);
      expect(piece.x, "part inside the tile").toBeGreaterThanOrEqual(tile.x);
      expect(piece.x + piece.width, "part inside the tile").toBeLessThanOrEqual(tile.x + tile.width);
      expect(piece.height, "a part never wraps").toBeLessThan(20);
    }
    expect(at.height, "two lines at most").toBeLessThanOrEqual(31);
    for (const [name, other] of [["readout", tileOf(chat).locator(".nt-dial-readout .nt-dial-digits")], ["-", minus(chat)], ["+", plus(chat)], ["label", tileOf(chat).locator(".nt-gauge-label")]] as const) {
      expect(apart(at, await box(other)), `the line over ${name}`).toBe(true);
    }
  });

  test("metric-dials-peso/REQ-15 with the longest line, the five sizes and 938 keep no page scroll, no clipping and four equal dials", async ({ chat }) => {
    scenario({ weight: 30, goal: 149.9, direction: "gain" });
    for (const size of [{ width: 1440, height: 900 }, { width: 1440, height: 780 }, { width: 1280, height: 768 }, { width: 1920, height: 1080 }, { width: 1920, height: 800 }, { width: 938, height: 780 }]) {
      await open(chat, size);
      const at = `${size.width}x${size.height}`;
      await expect(line(chat)).toHaveText("Meta 149.9 kg · faltan 119.9 kg");
      const scroll = await chat.evaluate(() => ({ vertical: document.documentElement.scrollHeight - innerHeight, horizontal: document.documentElement.scrollWidth - innerWidth }));
      // 938 is the narrowest wide layout; the page may scroll down there, as before the line.
      if (size.width !== 938) expect(scroll.vertical, `vertical page scroll at ${at}`).toBeLessThanOrEqual(0);
      expect(scroll.horizontal, `horizontal page scroll at ${at}`).toBeLessThanOrEqual(0);
      const clippedHere = await card(chat).locator(".nt-gauges > *, .nt-metrics, .nt-dial-line").evaluateAll((nodes) =>
        nodes.filter((node) => node.scrollHeight > node.clientHeight + 1 || node.scrollWidth > node.clientWidth + 1).map((node) => `${node.className}: ${node.scrollWidth}x${node.scrollHeight} > ${node.clientWidth}x${node.clientHeight}`)
      );
      expect(clippedHere, `clipped at ${at}`).toEqual([]);
      const widths = await card(chat).locator(".nt-gauges .nt-dial-box").evaluateAll((nodes) => nodes.map((node) => node.getBoundingClientRect().width));
      expect(Math.max(...widths) - Math.min(...widths), `dial widths ${widths} at ${at}`).toBeLessThanOrEqual(1);
    }
  });
});

/* ---------- Forced colours (US1: REQ-19) ---------- */

test.describe("forced colours @metric-dials-peso", () => {
  test.use({ forcedColors: "active" });

  test("metric-dials-peso/REQ-19 in forced-colors mode -, the knob, + and the link show an outline, and - and + keep an edge", async ({ chat }) => {
    // Forced colours drop box-shadows and translucent backgrounds, which drew both the focus ring and the buttons.
    scenario({ weight: 71.0 });
    await open(chat);
    expect(await chat.evaluate(() => matchMedia("(forced-colors: active)").matches)).toBe(true);
    for (const button of [minus(chat), plus(chat)]) {
      const edge = await button.evaluate((node) => ({ style: getComputedStyle(node).borderTopStyle, width: parseFloat(getComputedStyle(node).borderTopWidth) }));
      expect(edge.style).toBe("solid");
      expect(edge.width).toBeGreaterThanOrEqual(1);
    }
    await card(chat).getByRole("tab", { selected: true }).focus();
    for (const [name, target] of [["Bajar", minus(chat)], ["knob", slider(chat)], ["Subir", plus(chat)], ["link", lineLink(chat, "Sin meta")]] as const) {
      await chat.keyboard.press("Tab");
      await expect(target).toBeFocused();
      const ring = await target.evaluate((node) => ({ style: getComputedStyle(node).outlineStyle, width: parseFloat(getComputedStyle(node).outlineWidth) }));
      expect(ring.style, `${name} outline`).toBe("solid");
      expect(ring.width, `${name} outline`).toBeGreaterThanOrEqual(2);
    }
  });

  test("metric-dials-peso/REQ-27 in a light forced-colors theme the goal mark takes the text colour", async ({ chat }) => {
    // Forced colours leave SVG fills alone, so the white mark sat on a white canvas.
    scenario({ weight: 74.5, goal: 70, direction: "lose" });
    await chat.emulateMedia({ forcedColors: "active", colorScheme: "light" });
    await open(chat);
    const colours = await card(chat).locator(".nt-dial-mark").evaluate((node) => {
      const probe = document.body.appendChild(document.createElement("span"));
      probe.style.color = "CanvasText";
      const text = getComputedStyle(probe).color;
      probe.remove();
      return { fill: getComputedStyle(node).fill, text };
    });
    expect(colours.fill).toBe(colours.text);
  });
});
