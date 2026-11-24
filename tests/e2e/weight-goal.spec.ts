import type { APIRequestContext, Locator, Page } from "@playwright/test";
import { sql } from "./database";
import { expectIssues } from "./fixtures";
import { ask, openAssistant, chatUserId, clearGoalRows, createChatUser, deleteChatUser, expect, goalRows, seedLogs, serverLog, setGoalRow, setGoals, test } from "./assistant-helpers";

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

/* ---------- Meta de peso, in Configuración ---------- */

const NOV_2026 = new Date("2026-11-15T12:00:00");
const section = (page: Page) => page.locator("#meta-de-peso");
const field = (page: Page) => section(page).getByLabel("Meta (kg)");
const choose = (page: Page, label: "Aumentar" | "Disminuir") => section(page).getByRole("radio", { name: label });
const saveButton = (page: Page) => section(page).getByRole("button", { name: "Guardar meta" });
const removeButton = (page: Page) => section(page).getByRole("button", { name: "Quitar meta" });
const toastRegion = (page: Page) => page.locator('[aria-live="polite"]');

async function openSettings(page: Page, now: Date = NOV_2026) {
  await page.clock.setFixedTime(now);
  await page.goto("/settings");
  await expect(section(page).getByRole("heading", { name: "Meta de peso" })).toBeVisible();
}

/** Fills the form and presses "Guardar meta". */
async function fillAndSave(page: Page, direction: "Aumentar" | "Disminuir", goal: string) {
  await choose(page, direction).check();
  await field(page).fill(goal);
  await saveButton(page).click();
}

test.describe("Meta de peso @metric-dials-goal", () => {
  test("@smoke metric-dials-goal/REQ-1 REQ-2 REQ-11 with a weight and no goal the form is empty; saving shows the toast, keeps focus and writes one row", async ({ chat }) => {
    seedLogs([{ date: "2026-11-10", weight_kg: 74.5 }]);
    await openSettings(chat);
    await expect(section(chat).getByText("Tu peso actual: 74.5 kg")).toBeVisible();
    await expect(section(chat).getByRole("group", { name: "Objetivo" })).toBeVisible();
    await expect(choose(chat, "Aumentar")).not.toBeChecked();
    await expect(choose(chat, "Disminuir")).not.toBeChecked();
    await expect(field(chat)).toHaveValue("");

    await fillAndSave(chat, "Disminuir", "70");
    await expect(toastRegion(chat).getByText("Meta guardada")).toBeVisible();
    await expect(saveButton(chat)).toBeFocused();
    expect(goalRows()).toEqual([{ year: 2026, month: 11, goal_kg: 70, direction: "lose" }]);
    expect(savedGoal()).toBe(70);

    await fillAndSave(chat, "Aumentar", "80");
    await expect.poll(() => goalRows()).toEqual([{ year: 2026, month: 11, goal_kg: 80, direction: "gain" }]);
  });

  test("metric-dials-goal/REQ-1 with no weight the line says so", async ({ chat }) => {
    await openSettings(chat);
    await expect(section(chat).getByText("Aún no registras tu peso.")).toBeVisible();
  });

  test("metric-dials-goal/REQ-2 REQ-11 both fields empty: two inline refusals, focus on the choice", async ({ chat }) => {
    await openSettings(chat);
    await saveButton(chat).click();
    await expect(section(chat).getByText("Elige si quieres aumentar o disminuir de peso.")).toBeVisible();
    await expect(section(chat).getByText("Escribe tu meta en kilogramos.")).toBeVisible();
    await expect(section(chat).getByRole("group", { name: "Objetivo" }).getByRole("radio").first()).toBeFocused();
    expect(goalRows()).toEqual([]);
  });

  test("metric-dials-goal/REQ-3 REQ-11 a goal against the weight is refused under the field, with focus, and the refusal clears on change", async ({ chat }) => {
    seedLogs([{ date: "2026-11-10", weight_kg: 74.5 }]);
    await openSettings(chat);
    await fillAndSave(chat, "Disminuir", "74.6");
    const refusal = section(chat).getByText("Para disminuir, tu meta debe ser menor que tu peso actual (74.5 kg).");
    await expect(refusal).toBeVisible();
    await expect(field(chat)).toBeFocused();
    await expect(field(chat)).toHaveAttribute("aria-describedby", (await refusal.getAttribute("id")) ?? "");
    await expect(field(chat)).toHaveAttribute("aria-invalid", "true");
    expect(goalRows()).toEqual([]);

    await field(chat).fill("74.4");
    await expect(refusal).toBeHidden();
  });

  test("metric-dials-goal/REQ-3 the range and the decimals have their own texts", async ({ chat }) => {
    await openSettings(chat);
    for (const [goal, text] of [["29.9", "La meta debe estar entre 30 y 150 kg."], ["150.1", "La meta debe estar entre 30 y 150 kg."], ["70.55", "Usa un solo decimal, por ejemplo 70.5."]]) {
      await fillAndSave(chat, "Disminuir", goal);
      await expect(section(chat).getByText(text)).toBeVisible();
    }
    expect(goalRows()).toEqual([]);
  });

  test("metric-dials-goal/REQ-4 an inherited goal shows its month, creates no row, and saving replaces the note", async ({ chat }) => {
    setGoals({ weight: 70 });
    setGoalRow({ year: 2026, month: 10, goal_kg: 70, direction: "lose" });
    seedLogs([{ date: "2026-11-30", weight_kg: 68 }]);
    await openSettings(chat, new Date("2026-12-01T12:00:00"));
    await expect(field(chat)).toHaveValue("70");
    await expect(choose(chat, "Disminuir")).toBeChecked();
    await expect(section(chat).getByText("heredada de octubre", { exact: true })).toBeVisible();
    expect(goalRows()).toHaveLength(1);

    await fillAndSave(chat, "Disminuir", "66");
    await expect(section(chat).getByText(/heredada de/)).toBeHidden();
    expect(goalRows()).toEqual([
      { year: 2026, month: 10, goal_kg: 70, direction: "lose" },
      { year: 2026, month: 12, goal_kg: 66, direction: "lose" }
    ]);
  });

  test("metric-dials-goal/REQ-1 the section fits at 1440x900 and 360x800 (screenshots for review in test-results/)", async ({ chat }) => {
    seedLogs([{ date: "2026-11-10", weight_kg: 74.5 }]);
    setGoals({ weight: 70 });
    setGoalRow({ year: 2026, month: 10, goal_kg: 70, direction: "lose" });
    await openSettings(chat);
    for (const [width, height] of [[1440, 900], [360, 800]]) {
      await chat.setViewportSize({ width, height });
      expect(await chat.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
      await chat.screenshot({ path: `test-results/weight-goal-section-${width}x${height}.png` });
    }
  });

  test("metric-dials-goal/REQ-4 a row from another year names the year", async ({ chat }) => {
    setGoals({ weight: 70 });
    setGoalRow({ year: 2025, month: 10, goal_kg: 70, direction: "lose" });
    await openSettings(chat);
    await expect(section(chat).getByText("heredada de octubre de 2025")).toBeVisible();
  });

  test("metric-dials-goal/REQ-7 a goal with no history row shows the inferred direction", async ({ chat }) => {
    seedLogs([{ date: "2026-11-10", weight_kg: 74.5 }]);
    setGoals({ weight: 70 });
    await openSettings(chat);
    await expect(choose(chat, "Disminuir")).toBeChecked();
    setGoals({ weight: 80 });
    await chat.reload();
    await expect(choose(chat, "Aumentar")).toBeChecked();
  });

  test("metric-dials-goal/REQ-5 REQ-11 removing the goal empties the form, keeps the row and keeps focus", async ({ chat }) => {
    setGoals({ weight: 70 });
    setGoalRow({ year: 2026, month: 11, goal_kg: 70, direction: "lose" });
    await openSettings(chat);
    await removeButton(chat).click();
    await expect(toastRegion(chat).getByText("Meta quitada")).toBeVisible();
    await expect(field(chat)).toHaveValue("");
    await expect(choose(chat, "Disminuir")).not.toBeChecked();
    expect(savedGoal()).toBeNull();
    expect(goalRows()).toHaveLength(1);
    await expect(removeButton(chat)).toHaveAttribute("aria-disabled", "true");
    await expect(removeButton(chat)).toBeFocused();
  });

  test("metric-dials-goal/REQ-5 with no goal 'Quitar meta' is disabled", async ({ chat }) => {
    await openSettings(chat);
    await expect(removeButton(chat)).toHaveAttribute("aria-disabled", "true");
  });

  test.describe("failures", () => {
    test.use({ expectedIssues: expectIssues(/PUT \/api\/goals → 500/, /Failed to load resource.*500/, /\[meta-de-peso\]/) });

    test("metric-dials-goal/REQ-9 NFR Privacy a failed save changes nothing, keeps the typed values and logs the operation without a value", async ({ chat }) => {
      const logged: string[] = [];
      chat.on("console", (message) => message.type() === "error" && logged.push(message.text()));
      await chat.route("**/api/goals", (route) => route.fulfill({ status: 500, json: { error: "Internal error" } }));
      await openSettings(chat);
      await fillAndSave(chat, "Disminuir", "70");
      await expect(toastRegion(chat).getByText("No se pudo guardar tu meta")).toBeVisible();
      await expect(field(chat)).toHaveValue("70");
      await expect(choose(chat, "Disminuir")).toBeChecked();
      expect(savedGoal()).toBeNull();
      expect(goalRows()).toEqual([]);
      const entry = logged.find((text) => text.includes("[meta-de-peso]")) ?? "";
      expect(entry).toContain("save-goal");
      expect(entry).not.toContain("70");
    });

    test("metric-dials-goal/REQ-10 NFR Privacy a failed removal changes nothing and logs the operation without a value", async ({ chat }) => {
      const logged: string[] = [];
      chat.on("console", (message) => message.type() === "error" && logged.push(message.text()));
      setGoals({ weight: 70 });
      setGoalRow({ year: 2026, month: 11, goal_kg: 70, direction: "lose" });
      await chat.route("**/api/goals", (route) => route.fulfill({ status: 500, json: { error: "Internal error" } }));
      await openSettings(chat);
      await removeButton(chat).click();
      await expect(toastRegion(chat).getByText("No se pudo quitar tu meta")).toBeVisible();
      await expect(field(chat)).toHaveValue("70");
      expect(savedGoal()).toBe(70);
      expect(goalRows()).toHaveLength(1);
      const entry = logged.find((text) => text.includes("[meta-de-peso]")) ?? "";
      expect(entry).toContain("remove-goal");
      expect(entry).not.toContain("70");
    });
  });

  test("metric-dials-goal/REQ-11 while a request is in flight both buttons are disabled and do nothing, and they come back after", async ({ chat }) => {
    setGoals({ weight: 70 });
    await openSettings(chat);
    let release: () => void = () => {};
    const held = new Promise<void>((resolve) => (release = resolve));
    let requests = 0;
    await chat.route("**/api/goals", async (route) => {
      requests += 1;
      await held;
      await route.continue();
    });
    await fillAndSave(chat, "Disminuir", "69");
    await expect(saveButton(chat)).toHaveAttribute("aria-disabled", "true");
    await expect(removeButton(chat)).toHaveAttribute("aria-disabled", "true");
    // Playwright waits for an aria-disabled button to be enabled; force presses it anyway, as a user would.
    await saveButton(chat).click({ force: true });
    await removeButton(chat).click({ force: true });
    release();
    await expect(toastRegion(chat).getByText("Meta guardada")).toBeVisible();
    await expect(saveButton(chat)).not.toHaveAttribute("aria-disabled", "true");
    await expect(removeButton(chat)).not.toHaveAttribute("aria-disabled", "true");
    expect(requests).toBe(1);
    expect(savedGoal()).toBe(69);
  });

  test("metric-dials-goal/REQ-11 keyboard: the radios, the field and the buttons are reached with a visible focus", async ({ chat }) => {
    setGoals({ weight: 70 });
    await openSettings(chat);
    const hasRing = (locator: Locator) =>
      locator.evaluate((element) => {
        const style = getComputedStyle(element);
        return (style.outlineStyle !== "none" && parseFloat(style.outlineWidth) > 0) || style.boxShadow !== "none";
      });
    await section(chat).getByRole("radio", { checked: true }).focus();
    for (const target of [field(chat), saveButton(chat), removeButton(chat)]) {
      await chat.keyboard.press("Tab");
      await expect(target).toBeFocused();
      expect(await hasRing(target)).toBe(true);
    }
  });
});

test.describe("Assistant link @metric-dials-goal", () => {
  /** Asks the real assistant on `start` and returns the link of the given label. */
  async function askForLink(page: Page, message: string, label: string, start = "/") {
    await page.goto(start);
    const ui = await openAssistant(page);
    await ui.input.fill(message);
    await ui.send.click();
    const link = ui.panel.getByRole("link", { name: label });
    await expect(link).toBeVisible();
    return link;
  }

  for (const size of [{ width: 1440, height: 900 }, { width: 360, height: 800 }]) {
    test(`@smoke metric-dials-goal/REQ-8 "Fijar mi meta" opens Meta de peso in view at ${size.width}x${size.height}`, async ({ chat }) => {
      await chat.setViewportSize(size);
      const link = await askForLink(chat, "¿Cuál es mi meta de peso?", "Fijar mi meta");
      await link.click();
      await expect(chat).toHaveURL(/\/settings#meta-de-peso$/);
      await expect(chat.getByRole("heading", { name: "Meta de peso" })).toBeInViewport();
    });
  }

  test("metric-dials-goal/REQ-8 'Registrar mi peso' opens the dashboard", async ({ chat }) => {
    const link = await askForLink(chat, "Mi peso", "Registrar mi peso", "/settings");
    await link.click();
    await expect(chat).toHaveURL(/\/$/);
  });
});
