import { request as apiRequest, type APIRequestContext, type Page } from "@playwright/test";
import { sql } from "./database";
import { ask, chatUserId, clearGoalRows, clearPlan, createChatUser, deleteChatUser, expect, goalRows, PLAN_NAME, seedLogs, seedPlan, serverLog, setGoalRow, setGoals, setName, test } from "./assistant-helpers";
import { expectIssues } from "./fixtures";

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

/* ---------- The page ---------- */

const NOON = new Date(`${TODAY}T12:00:00`);
const field = (page: Page, name: string) => page.getByRole("textbox", { name, exact: true });
const step = (page: Page, direction: "Subir" | "Bajar", name: string) => page.getByRole("button", { name: new RegExp(`^${direction} ${name} `) });
const save = (page: Page) => page.getByRole("button", { name: "Guardar", exact: true });
const discard = (page: Page) => page.getByRole("button", { name: "Descartar", exact: true });
const state = (page: Page) => page.locator(".pf-state");
const toastRegion = (page: Page) => page.locator('[aria-live="polite"]');
const choose = (page: Page, label: "Aumentar" | "Disminuir") => page.getByRole("radio", { name: label, exact: true });

async function openProfile(page: Page, now: Date = NOON) {
  await page.clock.setFixedTime(now);
  await page.goto("/perfil");
  await expect(page.getByRole("heading", { name: "Perfil", level: 1 })).toBeVisible();
  // Dates are read in the browser, so this line only exists once the page is interactive.
  await expect(page.locator(".pf[data-ready]")).toBeVisible();
}

async function saveAndWait(page: Page) {
  const response = page.waitForResponse((item) => item.url().endsWith("/api/profile") && item.request().method() === "PUT");
  await save(page).click();
  expect((await response).status()).toBe(200);
  // An earlier save's toast may still be up: the newest comes first or last, so any one will do.
  await expect(toastRegion(page).getByText("Perfil guardado").first()).toBeVisible();
  await expect(state(page)).toHaveText("Todo guardado");
}

test.describe("Page @profile", () => {
  test("@smoke profile/REQ-1 REQ-12 opens from the account menu, counts the changes, saves them together and keeps them", async ({ chat }) => {
    seedMeasurements([{ date: "2026-11-10", waist: 93.5 }]);
    await chat.clock.setFixedTime(NOON);
    await chat.goto("/");
    await chat.getByRole("button", { name: /^Cuenta de/ }).click();
    const items = chat.getByRole("menu", { name: "Cuenta" }).getByRole("menuitem");
    await expect(items).toHaveText(["Perfil", "Papelera", "Cerrar sesión"]);
    await items.first().click();
    await expect(chat).toHaveURL(/\/perfil$/);
    await expect(chat.locator(".nt-sidebar [aria-current]")).toHaveCount(0);

    await expect(state(chat)).toHaveText("Todo guardado");
    await expect(save(chat)).toHaveAttribute("aria-disabled", "true");
    await expect(discard(chat)).toBeHidden();
    await field(chat, "Nombre").fill("Rafa");
    await field(chat, "Cintura").fill("92");
    await expect(state(chat)).toHaveText("2 cambios sin guardar");
    await field(chat, "Cintura").fill("93.5");
    await expect(state(chat)).toHaveText("1 cambio sin guardar");
    await field(chat, "Cintura").fill("92");
    await saveAndWait(chat);
    await expect(chat.locator(".nt-profile-btn strong")).toHaveText("Rafa");
    expect(measurements()).toEqual(["2026-11-10||93.5||", `${TODAY}||92||`]);

    await chat.reload();
    await expect(field(chat, "Nombre")).toHaveValue("Rafa");
    await expect(field(chat, "Cintura")).toHaveValue("92");
  });

  test("profile/REQ-1 signed out, the page sends to the login", async ({ browser, baseURL }) => {
    const context = await browser.newContext({ baseURL, storageState: { cookies: [], origins: [] } });
    const page = await context.newPage();
    await page.goto("/perfil");
    await expect(page).toHaveURL(/\/login$/);
    await context.close();
  });

  test("profile/REQ-2 birth date with its age, exercise days and notes with a counter", async ({ chat }) => {
    await openProfile(chat);
    await expect(chat.locator(".pf-age")).toHaveText("");
    await chat.getByLabel("Fecha de nacimiento").fill("1992-03-14");
    await expect(chat.locator(".pf-age")).toHaveText("34 años");
    await expect(chat.getByRole("radio", { name: "4 días" })).toBeChecked();
    await chat.getByRole("radio", { name: "6 días" }).check({ force: true });
    await expect(chat.getByText("0/1000")).toBeVisible();
    await field(chat, "Notas para tu próxima consulta").fill("Dolor de rodilla");
    await expect(chat.getByText("16/1000")).toBeVisible();
    await saveAndWait(chat);
    expect([privateRow(), column("activity_goal_days")]).toEqual(["1992-03-14||Dolor de rodilla", "6"]);

    await chat.getByLabel("Fecha de nacimiento").fill("");
    await field(chat, "Notas para tu próxima consulta").fill("");
    await saveAndWait(chat);
    expect(privateRow()).toBe("||");
  });

  test("profile/REQ-3 the picture is the initial until one is chosen, and the top bar follows the save", async ({ chat }) => {
    await openProfile(chat);
    const bar = chat.locator(".nt-profile-btn .nt-avatar");
    await expect(bar).toHaveText("R");
    await chat.getByRole("button", { name: "Cambiar imagen de perfil" }).click();
    const dialog = chat.getByRole("dialog", { name: "Elige tu imagen" });
    await expect(dialog.getByRole("button", { pressed: true })).toHaveAccessibleName("Usar tu inicial");
    for (const name of ["Aguacate", "Fresa", "Zanahoria", "Mandarina", "Brócoli", "Huevo", "Sandía"]) await expect(dialog.getByRole("button", { name })).toBeVisible();
    await dialog.getByRole("button", { name: "Aguacate" }).click();
    await dialog.getByRole("button", { name: "Listo" }).click();
    await expect(bar).toHaveText("R");
    await saveAndWait(chat);
    await expect(bar.locator("img")).toHaveAttribute("src", "/food/avocado.png");
    await chat.reload();
    await expect(chat.locator(".pf-photo img")).toHaveAttribute("src", "/food/avocado.png");
  });

  test("profile/REQ-4 the active plan with its date and link, or a way to get one", async ({ chat }) => {
    await openProfile(chat);
    await expect(chat.getByText("Aún no tienes un plan activo.")).toBeVisible();
    seedPlan({ times: "all" });
    try {
      await chat.reload();
      const plan = chat.getByRole("link", { name: new RegExp(PLAN_NAME) });
      await expect(plan).toContainText(/Desde /);
      await plan.click();
      await expect(chat).toHaveURL(/\/plans$/);
    } finally {
      clearPlan();
    }
  });

  test("profile/REQ-5 REQ-7 the number fields: steps, limits, start values, commas and emptying", async ({ chat }) => {
    seedMeasurements([{ date: "2026-11-10", chest: 160, waist: 92 }]);
    sql(`insert into profiles (user_id, height_cm, created_at, updated_at) values (${me()}, 174, now(), now())`);
    await openProfile(chat);
    const waist = field(chat, "Cintura");
    await step(chat, "Subir", "cintura").click();
    await expect(waist).toHaveValue("92.5");
    await waist.press("ArrowDown");
    await expect(waist).toHaveValue("92");
    await expect(step(chat, "Subir", "pecho")).toHaveAttribute("aria-disabled", "true");

    const arm = field(chat, "Brazo");
    await arm.focus();
    await arm.blur();
    await expect(arm).toHaveValue("");
    await expect(state(chat)).toHaveText("Todo guardado");
    await step(chat, "Bajar", "brazo").click();
    await expect(arm).toHaveValue("30");

    await waist.fill("93,5");
    await waist.blur();
    await expect(waist).toHaveValue("93.5");
    await waist.fill("");
    await waist.blur();
    await expect(waist).toHaveValue("92");

    await field(chat, "Estatura").fill("");
    await field(chat, "Estatura").blur();
    await expect(field(chat, "Estatura")).toHaveValue("");
    await expect(state(chat)).toHaveText("2 cambios sin guardar");
  });

  test("profile/REQ-5 holding a button repeats the step", async ({ chat }) => {
    seedMeasurements([{ date: "2026-11-10", waist: 92 }]);
    await openProfile(chat);
    const up = step(chat, "Subir", "cintura");
    await up.hover();
    await chat.mouse.down();
    await chat.clock.runFor(900);
    await chat.mouse.up();
    expect(Number(await field(chat, "Cintura").inputValue())).toBeGreaterThanOrEqual(94);
  });

  test("profile/REQ-6 the line under a measurement: the difference, then what it was, then the new difference", async ({ chat }) => {
    seedMeasurements([{ date: "2026-10-01", waist: 95, arm: 33 }, { date: "2026-11-10", waist: 93.5 }]);
    await openProfile(chat);
    const line = (name: string) => chat.locator(".pf-number", { has: field(chat, name) }).locator(".pf-line");
    await expect(line("Cintura")).toHaveText("−1.5 cm desde el 1 oct");
    await expect(line("Brazo")).toHaveText("Medido el 1 oct");
    await expect(line("Pecho")).toHaveText("");
    await field(chat, "Cintura").fill("92");
    await expect(line("Cintura")).toHaveText("antes 93.5 cm");
    await saveAndWait(chat);
    await expect(line("Cintura")).toHaveText("−1.5 cm desde el 10 nov");
  });

  test("profile/REQ-8 the weight saved here is the one the dashboard shows", async ({ chat }) => {
    seedLogs([{ date: "2026-12-12", weight_kg: 82 }]);
    await openProfile(chat);
    await expect(field(chat, "Peso actual")).toHaveValue("82.0");
    await expect(chat.getByText("Registrado el 12 dic")).toBeVisible();
    await field(chat, "Peso actual").fill("81.5");
    await saveAndWait(chat);
    await expect(chat.getByText("Registrado el 15 dic")).toBeVisible();
    await chat.goto("/");
    await expect(chat.getByRole("slider", { name: "Peso" })).toHaveAttribute("aria-valuenow", "81.5");
  });

  test("profile/REQ-9 an inherited goal names its month and is not a change", async ({ chat }) => {
    setGoals({ weight: 70 });
    setGoalRow({ year: 2026, month: 10, goal_kg: 70, direction: "lose" });
    seedLogs([{ date: "2026-11-30", weight_kg: 68 }]);
    await openProfile(chat);
    await expect(choose(chat, "Disminuir")).toBeChecked();
    await expect(chat.getByText("heredada de octubre", { exact: true })).toBeVisible();
    await field(chat, "Nombre").fill("Rafa");
    await saveAndWait(chat);
    expect(goalRows()).toHaveLength(1);
  });

  test("profile/REQ-9 REQ-10 the goal: refused against the weight on screen, fixed in one tap, removed on save", async ({ chat }) => {
    seedLogs([{ date: "2026-12-12", weight_kg: 82 }]);
    await openProfile(chat);
    await expect(choose(chat, "Disminuir")).not.toBeChecked();
    await choose(chat, "Disminuir").check({ force: true });
    await field(chat, "Meta de peso").fill("84");
    await save(chat).click();
    const refusal = chat.getByText("Para disminuir, tu meta debe ser menor que tu peso actual (82.0 kg).");
    await expect(refusal).toBeVisible();
    await expect(field(chat, "Meta de peso")).toBeFocused();
    await chat.getByRole("button", { name: "Cambiar a Aumentar" }).click();
    await expect(choose(chat, "Aumentar")).toBeFocused();
    await expect(refusal).toBeHidden();
    await saveAndWait(chat);
    expect(goalRows()).toEqual([{ year: 2026, month: 12, goal_kg: 84, direction: "gain" }]);

    await field(chat, "Peso actual").fill("84");
    await saveAndWait(chat);
    await field(chat, "Meta de peso").fill("83");
    await choose(chat, "Disminuir").check({ force: true });
    await field(chat, "Peso actual").fill("83");
    await save(chat).click();
    await expect(chat.getByText("tu peso actual (83.0 kg)")).toBeVisible();
    await expect(chat.getByRole("button", { name: /^Cambiar a (Aumentar|Disminuir)$/ })).toHaveCount(0);

    await chat.getByRole("button", { name: "Quitar meta" }).click();
    await expect(field(chat, "Meta de peso")).toHaveValue("");
    expect(column("weight_goal_kg")).toBe("84");
    await saveAndWait(chat);
    expect(column("weight_goal_kg")).toBe("");
    expect(goalRows()).toHaveLength(1);
  });

  test("profile/REQ-13 refused fields: nothing is stored, each has its message and the first gets the focus", async ({ chat }) => {
    seedMeasurements([{ date: "2026-11-10", waist: 92 }]);
    await openProfile(chat);
    await field(chat, "Nombre").fill("Rafa");
    await field(chat, "Correo").fill("demo");
    await field(chat, "Cintura").fill("45");
    await save(chat).click();
    await expect(field(chat, "Correo")).toBeFocused();
    await expect(field(chat, "Correo")).toHaveAccessibleDescription("Escribe un correo válido, por ejemplo nombre@correo.com.");
    await expect(field(chat, "Cintura")).toHaveAttribute("aria-invalid", "true");
    await expect(field(chat, "Cintura")).toHaveAccessibleDescription(/Debe estar entre 50 y 160 cm\./);
    expect(column("name")).toBe("Rafael");
    await field(chat, "Correo").fill("rafa@correo.com");
    await field(chat, "Cintura").fill("91");
    await expect(field(chat, "Cintura")).not.toHaveAttribute("aria-invalid", "true");
    await saveAndWait(chat);
    expect([column("name"), column("email")]).toEqual(["Rafa", "rafa@correo.com"]);
  });

  test.describe("a failed save", () => {
    test.use({ expectedIssues: expectIssues(/PUT \/api\/profile → 500/, /Failed to load resource.*500/, /\[perfil\]/) });

    test("profile/REQ-14 NFR Privacy keeps every change, says so, logs no value, and can be tried again", async ({ chat }) => {
      const logged: string[] = [];
      chat.on("console", (message) => message.type() === "error" && logged.push(message.text()));
      await openProfile(chat);
      await chat.route("**/api/profile", (route) => route.fulfill({ status: 500, json: { error: "Internal error" } }));
      await field(chat, "Cintura").fill("92");
      await save(chat).click();
      await expect(toastRegion(chat).getByText("No se pudo guardar tu perfil")).toBeVisible();
      await expect(field(chat, "Cintura")).toHaveValue("92");
      await expect(state(chat)).toHaveText("1 cambio sin guardar");
      expect(logged.find((text) => text.includes("[perfil]"))).not.toContain("92");
      await chat.unroute("**/api/profile");
      await saveAndWait(chat);
      expect(measurements()).toEqual([`${TODAY}||92||`]);
    });
  });

  test("profile/REQ-14 one save at a time, and what is typed meanwhile stays as a change", async ({ chat }) => {
    await openProfile(chat);
    let release: () => void = () => {};
    const held = new Promise<void>((resolve) => (release = resolve));
    let requests = 0;
    await chat.route("**/api/profile", async (route) => {
      requests += 1;
      await held;
      await route.continue();
    });
    await field(chat, "Cintura").fill("92");
    await save(chat).click();
    await expect(save(chat)).toHaveAttribute("aria-disabled", "true");
    await save(chat).click({ force: true });
    await discard(chat).click({ force: true });
    await expect(field(chat, "Cintura")).toHaveValue("92");
    await field(chat, "Brazo").fill("33");
    release();
    await expect(toastRegion(chat).getByText("Perfil guardado")).toBeVisible();
    expect(requests).toBe(1);
    await expect(field(chat, "Brazo")).toHaveValue("33");
    await expect(state(chat)).toHaveText("1 cambio sin guardar");
  });

  for (const scheme of ["light", "dark"] as const) {
    test(`profile/REQ-12 NFR Layout, Accessibility: 360 to 1440 px, ${scheme}: no sideways scroll, 44 px targets and the save bar in view`, async ({ chat }) => {
      setName("M".repeat(80));
      seedMeasurements([{ date: "2026-10-01", chest: 104, waist: 95 }, { date: "2026-11-10", waist: 93.5 }]);
      seedLogs([{ date: "2026-12-12", weight_kg: 82 }]);
      setGoals({ weight: 76 });
      setGoalRow({ year: 2026, month: 10, goal_kg: 76, direction: "lose" });
      sql(`insert into profiles (user_id, birth_date, height_cm, notes, created_at, updated_at) values (${me()}, '1992-03-14', 174, 'Dolor de rodilla al correr.', now(), now()); update users set avatar = 'avocado' where id = ${me()}`);
      await chat.emulateMedia({ colorScheme: scheme });
      await openProfile(chat);
      await field(chat, "Cintura").fill("45");
      await save(chat).click();
      for (const [width, height] of [[360, 740], [390, 844], [937, 900], [938, 900], [1440, 900]]) {
        await chat.setViewportSize({ width, height });
        expect(await chat.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), `${width}`).toBe(true);
        if (width <= 937) {
          await chat.evaluate(() => window.scrollTo(0, 0));
          await expect(save(chat)).toBeInViewport({ ratio: 1 });
          const small = await chat.locator(".pf :is(button, a, .pf-days label, .pf-choice label):visible").evaluateAll((nodes) => nodes.filter((node) => { const { width: w, height: h } = node.getBoundingClientRect(); return h < 43.5 || w < 43.5; }).map((node) => node.textContent || node.getAttribute("aria-label")));
          expect(small, `${width}`).toEqual([]);
        }
        await chat.screenshot({ path: `test-results/profile-${scheme}-${width}.png`, fullPage: true });
      }
    });
  }

  test("profile/REQ-13 NFR Accessibility: the whole form works with the keyboard, with a visible focus", async ({ chat }) => {
    seedLogs([{ date: "2026-12-12", weight_kg: 82 }]);
    await openProfile(chat);
    await chat.getByRole("button", { name: "Cambiar imagen de perfil" }).focus();
    const names: string[] = [];
    for (let press = 0; press < 40; press++) {
      const { name, ring } = await chat.evaluate(() => {
        const node = document.activeElement as HTMLInputElement;
        const shows = (element: Element | null) => {
          if (!element) return false;
          const style = getComputedStyle(element);
          return (style.outlineStyle !== "none" && parseFloat(style.outlineWidth) > 0) || style.boxShadow !== "none";
        };
        return { name: node.getAttribute("aria-label") || node.dataset.field || node.textContent || "", ring: shows(node) || shows(node.closest(".pf-input, .pf-number-box, label")) };
      });
      if (!(await chat.evaluate(() => !!document.activeElement?.closest(".pf")))) break;
      expect(ring, name).toBe(true);
      names.push(name);
      await chat.keyboard.press("Tab");
    }
    for (const key of ["name", "email", "birth_date", "notes", "height_cm", "weight_kg", "goal_kg", "chest_cm", "waist_cm", "arm_cm", "thigh_cm"]) expect(names, key).toContain(key);
    await field(chat, "Cintura").fill("92");
    await field(chat, "Cintura").press("Enter");
    await expect(toastRegion(chat).getByText("Perfil guardado")).toBeVisible();
  });
});

test("profile/NFR Accessibility in forced colours the chosen option and the focused field still show @profile", async ({ chat }) => {
  await chat.emulateMedia({ forcedColors: "active" });
  await openProfile(chat);
  const look = (name: string) => chat.getByRole("radio", { name }).evaluate((node) => getComputedStyle(node.parentElement!).backgroundColor);
  expect(await look("4 días")).not.toBe(await look("5 días"));
  await field(chat, "Cintura").focus();
  expect(await field(chat, "Cintura").evaluate((node) => getComputedStyle(node.closest(".pf-number-box")!).outlineStyle)).toBe("solid");
});

/* ---------- Leaving with unsaved changes ---------- */

test.describe("Leaving @profile", () => {
  const question = (page: Page) => page.getByRole("dialog", { name: "Tienes cambios sin guardar" });
  const answer = (page: Page, name: "Seguir editando" | "Salir sin guardar") => question(page).getByRole("button", { name }).click();
  const notes = (page: Page) => field(page, "Notas para tu próxima consulta");
  const sidebar = (page: Page, name: string) => page.getByRole("navigation", { name: "Principal" }).getByRole("link", { name });
  const path = (page: Page, pathname: string) => expect.poll(() => new URL(page.url()).pathname).toBe(pathname);

  /** Arrives from Recetario through the app, so there is a page of the app to go back to. */
  async function fromRecipes(page: Page) {
    await page.clock.setFixedTime(NOON);
    await page.goto("/recipes");
    await page.getByRole("button", { name: /^Cuenta de/ }).click();
    await page.getByRole("menuitem", { name: "Perfil" }).click();
    await expect(page.locator(".pf[data-ready]")).toBeVisible();
  }

  test("profile/REQ-15 back asks every time while there are changes, keeps them or leaves in one go", async ({ chat }) => {
    await fromRecipes(chat);
    await notes(chat).fill("Dolor de rodilla");
    for (let press = 0; press < 3; press++) {
      await chat.goBack();
      await expect(question(chat)).toBeVisible();
      await path(chat, "/perfil");
      await answer(chat, "Seguir editando");
      await expect(question(chat)).toBeHidden();
      await expect(notes(chat)).toHaveValue("Dolor de rodilla");
    }
    await chat.goBack();
    await answer(chat, "Salir sin guardar");
    await path(chat, "/recipes");
    await expect(chat.getByRole("heading", { name: "Perfil", level: 1 })).toHaveCount(0);
    await chat.goForward();
    await expect(notes(chat)).toHaveValue("");
  });

  test("profile/REQ-15 back with the question open keeps asking and never leaves", async ({ chat }) => {
    await fromRecipes(chat);
    await notes(chat).fill("Dolor de rodilla");
    await chat.goBack();
    await expect(question(chat)).toBeVisible();
    await chat.goBack();
    await expect(question(chat)).toBeVisible();
    await path(chat, "/perfil");
    await answer(chat, "Seguir editando");
    await expect(notes(chat)).toHaveValue("Dolor de rodilla");
  });

  for (const ending of ["save", "discard", "typed back"] as const) {
    test(`profile/REQ-15 with nothing unsaved (${ending}) one back leaves, and nothing is asked`, async ({ chat }) => {
      await fromRecipes(chat);
      await notes(chat).fill("Dolor de rodilla");
      await expect(state(chat)).toHaveText("1 cambio sin guardar");
      if (ending === "save") await saveAndWait(chat);
      else if (ending === "discard") await discard(chat).click();
      else await notes(chat).fill("");
      await expect(state(chat)).toHaveText("Todo guardado");
      await chat.goBack();
      await path(chat, "/recipes");
      await expect(question(chat)).toBeHidden();
    });
  }

  test("profile/REQ-15 back after a reload still takes one press", async ({ chat }) => {
    await fromRecipes(chat);
    await notes(chat).fill("Dolor de rodilla");
    await saveAndWait(chat);
    await chat.reload();
    await expect(chat.locator(".pf[data-ready]")).toBeVisible();
    await chat.goBack();
    await path(chat, "/recipes");
  });

  test("profile/REQ-15 a link asks; staying keeps the changes, leaving opens it, and back from there returns", async ({ chat }) => {
    await fromRecipes(chat);
    await sidebar(chat, "Planes").hover();
    await notes(chat).fill("Dolor de rodilla");
    await sidebar(chat, "Planes").click();
    await expect(question(chat)).toBeVisible();
    await chat.keyboard.press("Escape");
    await expect(question(chat)).toBeHidden();
    await path(chat, "/perfil");
    await expect(notes(chat)).toHaveValue("Dolor de rodilla");
    await sidebar(chat, "Planes").click();
    await answer(chat, "Salir sin guardar");
    await path(chat, "/plans");
    await expect.poll(() => chat.evaluate(() => history.scrollRestoration)).toBe("auto");
    await chat.goBack();
    await path(chat, "/perfil");
    await expect(notes(chat)).toHaveValue("");
    await chat.goBack();
    await path(chat, "/recipes");
  });

  test("profile/REQ-15 with no changes a link opens at once", async ({ chat }) => {
    await fromRecipes(chat);
    await sidebar(chat, "Planes").click();
    await path(chat, "/plans");
    await expect(question(chat)).toBeHidden();
  });

  test("profile/REQ-15 'Cerrar sesión' asks first, and staying keeps the session", async ({ chat }) => {
    await openProfile(chat);
    await notes(chat).fill("Dolor de rodilla");
    let logouts = 0;
    // Never really signs out: the session is the one every test of this file uses.
    await chat.route("**/api/auth/logout", (route) => {
      logouts += 1;
      return route.fulfill({ json: { ok: true } });
    });
    const signOut = async () => {
      await chat.getByRole("button", { name: /^Cuenta de/ }).click();
      await chat.getByRole("menuitem", { name: "Cerrar sesión" }).click();
    };
    await signOut();
    await answer(chat, "Seguir editando");
    expect(logouts).toBe(0);
    await expect(notes(chat)).toHaveValue("Dolor de rodilla");
    await signOut();
    await answer(chat, "Salir sin guardar");
    await expect.poll(() => logouts).toBe(1);
  });

  test("profile/REQ-15 reloading with changes shows the browser's own warning, and without changes does not", async ({ chat }) => {
    await openProfile(chat);
    const warnings: string[] = [];
    chat.on("dialog", (dialog) => {
      warnings.push(dialog.type());
      return dialog.accept();
    });
    await notes(chat).pressSequentially("Dolor");
    await chat.reload();
    expect(warnings).toEqual(["beforeunload"]);
    await expect(notes(chat)).toHaveValue("");
    await chat.reload();
    expect(warnings).toHaveLength(1);
  });

  test("profile/REQ-15 Descartar puts back what is saved, and Deshacer brings the changes back without losing newer ones", async ({ chat }) => {
    await openProfile(chat);
    await notes(chat).fill("Dolor de rodilla");
    await field(chat, "Cintura").fill("92");
    await discard(chat).click();
    await expect(toastRegion(chat).getByText("Cambios descartados")).toBeVisible();
    await expect(save(chat)).toBeFocused();
    await expect(notes(chat)).toHaveValue("");
    await expect(field(chat, "Cintura")).toHaveValue("");
    await field(chat, "Cintura").fill("90");
    await chat.getByRole("button", { name: "Deshacer" }).click();
    await expect(notes(chat)).toHaveValue("Dolor de rodilla");
    await expect(field(chat, "Cintura")).toHaveValue("90");
    await expect(state(chat)).toHaveText("2 cambios sin guardar");
  });
});

test("profile/REQ-16 Privacidad lists the profile data, says what the assistant does not use, and has a new date @profile", async ({ page }) => {
  await page.goto("/privacidad");
  await expect(page.getByText("Actualizado el 15 de diciembre de 2026")).toBeVisible();
  const stored = page.getByRole("listitem").filter({ hasText: "fecha de nacimiento" });
  for (const data of ["estatura", "medidas", "notas", "peso", "meta"]) await expect(stored).toContainText(data);
  await expect(page.getByText("Tu fecha de nacimiento, estatura, medidas y notas solo aparecen en tu página Perfil. El asistente no las usa.")).toBeVisible();
});
