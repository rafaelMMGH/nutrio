import type { APIRequestContext, Page } from "@playwright/test";
import { sql } from "./database";
import { expectIssues } from "./fixtures";
import { ask, openAssistant, chatUserId, clearGoalRows, createChatUser, deleteChatUser, expect, goalRows, seedLogs, serverLog, setGoalRow, setGoals, test } from "./assistant-helpers";

// specs/metric-dials-goal: the goal through the profile's API (this describe) and "Meta de peso" on /perfil, where it moved
// with specs/profile REQ-9 and REQ-11. Every spec file runs as its own user (assistant-helpers), so nothing here touches the main user's goal or history.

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
  const put = (request: APIRequestContext, data: unknown, headers: Record<string, string> = {}) => request.put("/api/profile", { data, headers });
  const body = (kg: number, direction: "gain" | "lose" | undefined, month = "11") => ({ today: `2026-${month}-15`, changes: { goal: { kg, direction } } });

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
    const response = await put(chatContext.request, { today: "2026-11-15", changes: { goal: null } });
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
    for (const data of [body(20, "lose"), body(70.55, "lose"), body(150.1, "gain"), body(70, undefined), body(70, "lose", "13"), body(70, "lose", "00")]) {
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

  test("metric-dials-peso/REQ-14 the daily log rejects a weight of 20 (it deferred to this feature's limits)", async ({ chatContext }) => {
    expect((await chatContext.request.put(`/api/daily-logs/${TODAY}`, { data: { weight_kg: 20 } })).status()).toBe(400);
  });

  test("metric-dials-goal/REQ-7 after a save the assistant reads the new goal", async ({ chatContext }) => {
    await put(chatContext.request, body(70, "lose"));
    const { body: answer } = await ask(chatContext.request, "¿Cuál es mi meta de peso?");
    expect(answer.answer).toBe("Tu meta de peso es 70 kg.");
  });

  test("metric-dials-goal/REQ-9 a failing save is a 500 that logs the operation and no value", async ({ chatContext }) => {
    const log = serverLog();
    const response = await put(chatContext.request, body(70, "lose"), { "x-e2e-fail": "profile" });
    expect(response.status()).toBe(500);
    expect(savedGoal()).toBeNull();
    await expect.poll(() => log.since(), { timeout: 2000 }).toContain("[api/profile]");
    // The entry's first line carries the operation and the error message; the stack below it holds line numbers.
    const entry = log.since().split("\n").find((line) => line.startsWith("[api/profile]")) ?? "";
    expect(entry).toContain("save-profile");
    expect(entry).not.toContain("70");
  });
});

/* ---------- Meta de peso, on the profile ---------- */

const NOV_2026 = new Date("2026-11-15T12:00:00");
const section = (page: Page) => page.locator("#meta-de-peso");
const field = (page: Page) => section(page).getByRole("textbox", { name: "Meta de peso" });
const choose = (page: Page, label: "Aumentar" | "Disminuir") => section(page).getByRole("radio", { name: label });
const saveButton = (page: Page) => page.getByRole("button", { name: "Guardar", exact: true });
const removeButton = (page: Page) => section(page).getByRole("button", { name: "Quitar meta" });
const toastRegion = (page: Page) => page.locator('[aria-live="polite"]');

async function openProfile(page: Page, now: Date = NOV_2026) {
  await page.clock.setFixedTime(now);
  await page.goto("/perfil");
  await expect(section(page).getByRole("heading", { name: "Meta de peso" })).toBeVisible();
  await expect(page.locator(".pf[data-ready]")).toBeVisible();
}

/** Fills the goal and presses "Guardar". The radios are drawn by their labels, so check() is forced on the input itself. */
async function fillAndSave(page: Page, direction: "Aumentar" | "Disminuir", goal: string) {
  await choose(page, direction).check({ force: true });
  await field(page).fill(goal);
  await saveButton(page).click();
}

test.describe("Meta de peso @metric-dials-goal", () => {
  test("@smoke metric-dials-goal/REQ-1 REQ-2 REQ-11 with a weight and no goal the goal is empty; saving shows the toast, keeps focus and writes one row", async ({ chat }) => {
    seedLogs([{ date: "2026-11-10", weight_kg: 74.5 }]);
    await openProfile(chat);
    await expect(chat.getByRole("textbox", { name: "Peso actual" })).toHaveValue("74.5");
    await expect(section(chat).getByRole("group", { name: "Objetivo" })).toBeVisible();
    await expect(choose(chat, "Aumentar")).not.toBeChecked();
    await expect(choose(chat, "Disminuir")).not.toBeChecked();
    await expect(field(chat)).toHaveValue("");

    await fillAndSave(chat, "Disminuir", "70");
    await expect(toastRegion(chat).getByText("Perfil guardado")).toBeVisible();
    await expect(saveButton(chat)).toBeFocused();
    expect(goalRows()).toEqual([{ year: 2026, month: 11, goal_kg: 70, direction: "lose" }]);
    expect(savedGoal()).toBe(70);

    await fillAndSave(chat, "Aumentar", "80");
    await expect.poll(() => goalRows()).toEqual([{ year: 2026, month: 11, goal_kg: 80, direction: "gain" }]);
  });

  test("metric-dials-goal/REQ-2 REQ-11 a goal without its direction, or a direction without its goal, is refused in its place", async ({ chat }) => {
    await openProfile(chat);
    await field(chat).fill("70");
    await saveButton(chat).click();
    await expect(section(chat).getByText("Elige si quieres aumentar o disminuir de peso.")).toBeVisible();
    await expect(section(chat).getByRole("group", { name: "Objetivo" }).getByRole("radio").first()).toBeFocused();

    await choose(chat, "Disminuir").check({ force: true });
    await field(chat).fill("");
    await saveButton(chat).click();
    await expect(section(chat).getByText("Escribe tu meta en kilogramos.")).toBeVisible();
    await expect(field(chat)).toBeFocused();
    expect(goalRows()).toEqual([]);
  });

  test("metric-dials-goal/REQ-3 REQ-11 a goal against the weight is refused under the field, with focus, and the refusal clears on change", async ({ chat }) => {
    seedLogs([{ date: "2026-11-10", weight_kg: 74.5 }]);
    await openProfile(chat);
    await fillAndSave(chat, "Disminuir", "74.6");
    const refusal = section(chat).getByText("Para disminuir, tu meta debe ser menor que tu peso actual (74.5 kg).");
    await expect(refusal).toBeVisible();
    await expect(field(chat)).toBeFocused();
    await expect(field(chat)).toHaveAttribute("aria-describedby", new RegExp((await refusal.getAttribute("id")) ?? "missing"));
    await expect(field(chat)).toHaveAttribute("aria-invalid", "true");
    expect(goalRows()).toEqual([]);

    await field(chat).fill("74.4");
    await expect(refusal).toBeHidden();
  });

  test("metric-dials-goal/REQ-3 the range and the decimals have their own texts", async ({ chat }) => {
    await openProfile(chat);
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
    await openProfile(chat, new Date("2026-12-01T12:00:00"));
    await expect(field(chat)).toHaveValue("70.0");
    await expect(choose(chat, "Disminuir")).toBeChecked();
    await expect(section(chat).getByText("heredada de octubre", { exact: true })).toBeVisible();
    expect(goalRows()).toHaveLength(1);

    await fillAndSave(chat, "Disminuir", "66");
    await expect(toastRegion(chat).getByText("Perfil guardado")).toBeVisible();
    await expect(section(chat).getByText(/heredada de/)).toBeHidden();
    expect(goalRows()).toEqual([
      { year: 2026, month: 10, goal_kg: 70, direction: "lose" },
      { year: 2026, month: 12, goal_kg: 66, direction: "lose" }
    ]);
  });

  test("metric-dials-goal/REQ-4 a row from another year names the year", async ({ chat }) => {
    setGoals({ weight: 70 });
    setGoalRow({ year: 2025, month: 10, goal_kg: 70, direction: "lose" });
    await openProfile(chat);
    await expect(section(chat).getByText("heredada de octubre de 2025")).toBeVisible();
  });

  test("metric-dials-goal/REQ-7 a goal with no history row shows the inferred direction", async ({ chat }) => {
    seedLogs([{ date: "2026-11-10", weight_kg: 74.5 }]);
    setGoals({ weight: 70 });
    await openProfile(chat);
    await expect(choose(chat, "Disminuir")).toBeChecked();
    setGoals({ weight: 80 });
    await chat.reload();
    await expect(choose(chat, "Aumentar")).toBeChecked();
  });

  test("metric-dials-goal/REQ-5 REQ-11 removing the goal empties the fields and keeps focus; saving clears it and keeps the row", async ({ chat }) => {
    setGoals({ weight: 70 });
    setGoalRow({ year: 2026, month: 11, goal_kg: 70, direction: "lose" });
    await openProfile(chat);
    await removeButton(chat).click();
    await expect(field(chat)).toHaveValue("");
    await expect(choose(chat, "Disminuir")).not.toBeChecked();
    await expect(removeButton(chat)).toHaveAttribute("aria-disabled", "true");
    await expect(removeButton(chat)).toBeFocused();
    expect(savedGoal()).toBe(70);
    await saveButton(chat).click();
    await expect(toastRegion(chat).getByText("Perfil guardado")).toBeVisible();
    expect(savedGoal()).toBeNull();
    expect(goalRows()).toHaveLength(1);
  });

  test("metric-dials-goal/REQ-5 with no goal 'Quitar meta' is disabled", async ({ chat }) => {
    await openProfile(chat);
    await expect(removeButton(chat)).toHaveAttribute("aria-disabled", "true");
  });

  test.describe("failures", () => {
    test.use({ expectedIssues: expectIssues(/PUT \/api\/profile → 500/, /Failed to load resource.*500/, /\[perfil\]/) });

    test("metric-dials-goal/REQ-9 NFR Privacy a failed save changes nothing, keeps the typed values and logs the operation without a value", async ({ chat }) => {
      const logged: string[] = [];
      chat.on("console", (message) => message.type() === "error" && logged.push(message.text()));
      await chat.route("**/api/profile", (route) => route.fulfill({ status: 500, json: { error: "Internal error" } }));
      await openProfile(chat);
      await fillAndSave(chat, "Disminuir", "70");
      await expect(toastRegion(chat).getByText("No se pudo guardar tu perfil")).toBeVisible();
      await expect(field(chat)).toHaveValue("70.0");
      await expect(choose(chat, "Disminuir")).toBeChecked();
      expect(savedGoal()).toBeNull();
      expect(goalRows()).toEqual([]);
      const entry = logged.find((text) => text.includes("[perfil]")) ?? "";
      expect(entry).toContain("save-profile");
      expect(entry).not.toContain("70");
    });

    test("metric-dials-goal/REQ-10 a failed removal changes nothing and stays as a change to save", async ({ chat }) => {
      setGoals({ weight: 70 });
      setGoalRow({ year: 2026, month: 11, goal_kg: 70, direction: "lose" });
      await chat.route("**/api/profile", (route) => route.fulfill({ status: 500, json: { error: "Internal error" } }));
      await openProfile(chat);
      await removeButton(chat).click();
      await saveButton(chat).click();
      await expect(toastRegion(chat).getByText("No se pudo guardar tu perfil")).toBeVisible();
      await expect(chat.getByText("1 cambio sin guardar")).toBeVisible();
      expect(savedGoal()).toBe(70);
      expect(goalRows()).toHaveLength(1);
    });
  });
});

test("metric-dials-goal/REQ-8 profile/REQ-11 'Meta de peso' is no longer in Configuración @metric-dials-goal", async ({ chat }) => {
  await chat.goto("/settings");
  await expect(chat.getByRole("heading", { name: "Configuración", level: 1 })).toBeVisible();
  await expect(chat.getByText("Meta de peso")).toHaveCount(0);
  expect((await chat.request.put("/api/goals", { data: { weight_goal_kg: null } })).status()).toBe(404);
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
      await expect(chat).toHaveURL(/\/perfil#meta-de-peso$/);
      await expect(chat.getByRole("heading", { name: "Meta de peso" })).toBeInViewport();
    });
  }

  test("metric-dials-goal/REQ-8 'Registrar mi peso' opens the dashboard", async ({ chat }) => {
    const link = await askForLink(chat, "Mi peso", "Registrar mi peso", "/settings");
    await link.click();
    await expect(chat).toHaveURL(/\/$/);
  });
});
