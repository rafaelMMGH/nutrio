import type { APIRequestContext, Locator, Page } from "@playwright/test";
import { sql } from "./database";
import { chatUserId, clearGoalRows, createChatUser, deleteChatUser, expect, seedLogs, setGoalRow, setGoals, test } from "./assistant-helpers";
import { expectIssues } from "./fixtures";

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
