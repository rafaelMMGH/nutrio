# Plan: Metric dials, goal

**Spec:** [spec.md](spec.md) v1.0 (approved, Gate 1, 2026-11-23) · **Decisions:** [decisions.md](decisions.md) · **Tasks:** [tasks.md](tasks.md) · **Version:** 1.0

> Budget: ~150 lines. The *how*; the *what* is in the spec. Starts from `specs/metric-dials/plan.md` ("Data model and migration", "Interfaces", "Direction and reached rule", the US2 parts), corrected against the code of 2026-11-23.

## Approach

Pure rules first, then storage, API, UI, as `metrics.ts` and `dial-logic.ts` do: every rule the spec's examples state (tenths, latest weight, latest row, direction, validation, inherited note) lives in `src/lib/weight-goal.ts`, which unit tests import without React, Prisma or `next/*`. The form, the route and the settings page call it; nothing re-implements a rule.

- **History is not an AppDb collection** (constitution 3). In this feature only the settings page reads the rows and only the goals route writes them; the assistant and the dashboard keep reading `users.weight_goal_kg` (REQ-7) and do not need the direction until US4 of `metric-dials`. So no change to `types.ts`, `db.ts` (`emptyDb`), `store.ts` (`models`, `insertOrder`, `scalarFields`), `memdb`. The page reads rows with `prisma.weightGoalMonth.findMany({ where: { user_id }, orderBy: { seq: "asc" } })` and `latestRow` picks the greatest (year, month). US4 adds the collection when the assistant needs it.
- **Weights** come from the existing loader: new `needs.weightGoal = ["dailyLogs"]` in `queries.ts`; the page calls `loadFor(user, "settings", "weightGoal")`, the route `loadFor(auth.user, "weightGoal")`, both scoped to the session user (REQ-12), both through `latestWeight(db.dailyLogs)`.
- **Code checked 2026-11-23:** `db.ts` is still used only for `emptyDb` (login route, `store.ts`, unit tests) and `storageDir`; `readDb`/`saveDb`/`updateDb` are dead (legacy, not touched). `store.ts` is the live loader. Neither changes.
- **Order of commits** (one concern each, see tasks): rules → migration (STOP) → API range and contract → Meta de peso UI → modal without "Meta (kg)" → assistant link. Between the API commit and the modal commit, a goal edited in the old modal on :3000 gets the REQ-13 behaviour (400, toast "No se pudo guardar tu meta", nothing changes); weight saves keep working. That window lasts two commits on the feature branch and is accepted: no silent failure, and REQ-13 needs exactly that answer for an out-of-date page.

## Components

| Component | Change | Files |
|---|---|---|
| Goal rules | new | src/lib/weight-goal.ts |
| History table | new model, migration | prisma/schema.prisma, prisma/migrations/`<YYYYMMDDHHMMSS>`_weight_goal_months/migration.sql |
| Goal API | modified | src/lib/validation/schemas.ts (`goalsSchema`), src/app/api/goals/route.ts, src/lib/domain/queries.ts (`needs.weightGoal`), src/lib/server/test-hooks.ts (`x-e2e-fail: goals`) |
| Meta de peso | new | src/components/settings/WeightGoalForm.tsx, src/components/settings/weight-goal.css, src/app/(dashboard)/settings/page.tsx |
| Modal | modified | src/components/nutrio/DataColumn.tsx (WeightDialog loses "Meta (kg)"), src/components/nutrio/Dashboard.tsx (`saveWeight(weight)` no longer calls `/api/goals`; `weightGoal` becomes the server prop) |
| Assistant | modified | src/lib/domain/chat-metrics.ts (lines 156, 217: "Fijar mi meta" → `/settings#meta-de-peso`; "Registrar mi peso" stays `/`) |

## Data model

`WeightGoalMonth` → `weight_goal_months`: `id text` pk, `seq serial` (`Int @default(autoincrement())`), `user_id text` FK `users(id)` ON DELETE RESTRICT ON UPDATE CASCADE (as `daily_logs`), `year int`, `month int`, `goal_kg double precision`, `direction text`, `created_at`/`updated_at timestamptz(3)`. Unique `(user_id, year, month)`. Hand-written CHECKs `weight_goal_months_month_check` (month BETWEEN 1 AND 12) and `weight_goal_months_direction_check` (direction IN ('gain','lose')). No json column, no `deleted_at`: never deleted, not in the Papelera (D8, a documented exception to soft delete). Reads order by `seq`; "latest" is by (year, month), never by `seq`. `User` gains `weightGoalMonths WeightGoalMonth[]`. Row id `wgm-<user_id>-<YYYY>-<MM>`, the same in seed and route.

- **Folder:** created with the real timestamp at the time of writing (`date +%Y%m%d%H%M%S`, later than `20261018120000_daily_log_report`), never edited after it is applied (Prisma checksums it).
- **DDL, offline:** `git show HEAD:prisma/schema.prisma > <scratchpad>/schema.head.prisma`; `npx prisma migrate diff --from-schema <scratchpad>/schema.head.prisma --to-schema prisma/schema.prisma --script` (Prisma 7.10: two schema files, no connection). CHECKs appended by hand; Prisma does not model them, so `migrate dev` does not report drift.
- **Seed** (REQ-6), between `-- seed:begin` / `-- seed:end` so the seed proof runs the exact text:
  `INSERT INTO weight_goal_months (id, user_id, year, month, goal_kg, direction, created_at, updated_at) SELECT 'wgm-' || u.id || '-' || to_char(current_date, 'YYYY-MM'), u.id, extract(year FROM current_date)::int, extract(month FROM current_date)::int, u.weight_goal_kg, CASE WHEN u.weight_goal_kg < (SELECT round(d.weight_kg::numeric, 1) FROM daily_logs d WHERE d.user_id = u.id AND d.weight_kg IS NOT NULL ORDER BY d.date DESC LIMIT 1) THEN 'lose' ELSE 'gain' END, now(), now() FROM users u WHERE u.weight_goal_kg IS NOT NULL ON CONFLICT DO NOTHING;`
  Soft-deleted users included; goals outside 30–150 or with two decimals copied unchanged; a NULL comparison (no weight) gives 'gain'; `round(numeric, 1)` is half away from zero, i.e. half up for weights (D17). The month is the database session's `current_date` (see Risks).
- **E2E databases** build from `prisma/migrations` (`scripts/seed-e2e.ts` applies every migration to an empty database, then loads the snapshot), so the e2e suite has the table before the user's database does, and its seed inserts nothing (no users yet): the demo user (goal 70) has no row there, which exercises the REQ-7 inference path.
- **Running it (STOP task).** Ask, in this order: (1) suggested backup `pg_dump --no-owner --dbname "$DATABASE_URL" > <scratchpad>/pre-weight-goal-months.sql`; (2) `psql -c "show timezone; select current_date"` on the real database, to confirm the seed month is the user's month; (3) `npm run db:migrate` (`prisma migrate dev`). On drift it offers a reset: never accept or run `prisma migrate reset`; fallback `npx prisma migrate deploy`. If it asks to name a *new* migration, cancel (schema and file disagree). **Effect:** the table, its index, FK and checks; one row per user with a goal; one `_prisma_migrations` row. **Undo** (destructive, its own yes): restore the dump, or `DROP TABLE weight_goal_months` and delete its `_prisma_migrations` row, then revert the commit. (4) `npm run db:generate`: rewrites `src/generated/prisma` under the running :3000 server, which may log errors until the user restarts it; said at the stop.
- **`npm run db:import -- --replace`** truncates every table (`scripts/import-db-json.ts:83`), this one included (D9).

## Interfaces

- **`PUT /api/goals`** (session user only; no user id in the body):
  - save `{ weight_goal_kg: number, direction: "gain" | "lose", year: int, month: int 1–12 }`; remove `{ weight_goal_kg: null }`; `{ activity_goal_days }` alone unchanged.
  - `goalsSchema`: goal 30–150 and `isTenths` (was 20–400, `schemas.ts:78-81`); a number goal without direction, year or month is rejected; year an integer 1000–9999; a removal ignores direction, year and month. Weight limits (`dailyLogSchema`, 20–400) untouched until US3.
  - Route: zod parse → `loadFor(auth.user, "weightGoal")` → `validateGoal({ direction, goal, weight: latestWeight(db.dailyLogs) })` → refusal is a 400 → `prisma.$transaction(async (tx) => { tx.user.update(...); tx.weightGoalMonth.upsert({ where: { user_id_year_month }, ... }) })`. The user update comes first: its row lock serialises overlapping saves, so the active goal and the month row always come from the same save. Removal is the user update alone, no history write.
  - Errors: `ZodError` and refusals → 400 via `badRequest`, unlogged (as the chat route); anything else → `console.error("[api/goals]", { op: "save-goal" | "remove-goal" }, error)` and 500. Never logs the body or a value (NFR Privacy). `testHooks` gains `x-e2e-fail: goals` (a goals-only flag; `x-e2e-fail: chat` unchanged) so e2e can force the 500 path.
- **`src/lib/weight-goal.ts`** (pure): `toTenths(kg)` (integer tenths, half up, float-safe: 74.45 → 745, 70.05 → 701); `isTenths(n)`; `latestWeight(logs)` (weight of the greatest date with a non-null weight); `latestRow(rows)` (greatest year, month); `inferDirection(goal, weight)` ('lose' when goal < tenths(weight)/10, else 'gain'; no weight 'gain'); `goalDirection(goal, row, weight)` (null without goal; the row's direction when its `goal_kg` equals the goal, else inferred); `validateGoal({ direction, goalText | goal, weight })` → ordered refusals `{ field: "direction" | "goal", message }` with the exact REQ-2/REQ-3 texts (order: missing, range, decimals, direction against W); `inheritedNote(row, goal, { year, month })` → "heredada de octubre" / "heredada de octubre de 2025" / null (only when the row's goal equals the active goal and its month is before the current one); `formatKg` one decimal with a period.
- **Meta de peso** (client component inside an `article.card`, `id="meta-de-peso"`, `scroll-margin-top` for the sticky bar), placed first on Configuración, above the existing two-card `.split`, so the assistant link lands with it in view. Props from the server page: active goal, latest row, latest weight. `fieldset`/`legend` "Objetivo" with two radios; `<input type="number" min=30 max=150 step=0.1>` labelled "Meta (kg)" in a `noValidate` form; refusals as `<p id>` under the field with `aria-describedby`/`aria-invalid`, cleared on change, focus to the first refused field. Inherited note and the month sent with the save are computed in the browser after mount (`new Date()`, no hydration mismatch, D12). Results: `toast.success("Meta guardada" | "Meta quitada")`, `toast.error("No se pudo guardar tu meta" | "No se pudo quitar tu meta")` through the app's sonner Toaster (polite live region). Failures: `console.error("[meta-de-peso]", { op }, error)`, never a value; typed values kept. "Guardar meta" and "Quitar meta" use `aria-disabled="true"` (and ignore activation) while a request is in flight and "Quitar meta" also without a goal: the native `disabled` would drop focus to `<body>` when the focused button disables itself, which REQ-11 forbids ("without moving focus"). After success, `router.refresh()`.

## Readers of the active goal (all keep reading `users.weight_goal_kg`, REQ-7)

`src/app/(dashboard)/page.tsx:30` (unchanged); `Dashboard.tsx` (state → prop, no write); `DataColumn.tsx` (dialog no longer gets the goal); `src/lib/metrics.ts` and `src/lib/progress.ts` `weightStats` (unchanged); `chat-metrics.ts:148, 208` (unchanged reads; links only); goals route (writer); `db.ts` `emptyDb` (null, unchanged); tests `tests/unit/memdb.ts`, `tests/shared/assistant-fixture.ts`, `tests/shared/progress-fixture.ts`, `tests/e2e/assistant-helpers.ts:308` `setGoals` (the no-row path; `removeUserRows` must delete `weight_goal_months` first because of the RESTRICT FK). `src/server.js` and the import script do not read it.

## Dependencies

| Dependency | Reason | Needs approval |
|---|---|---|
| none | | |

## Testing strategy

- **Unit, fail-first** (`npx tsx --test tests/unit/<file>.test.ts`, then `npm run test:unit`): `weight-goal.test.ts` (new: every REQ-2, 3, 4, 6, 7 example and the Precision NFR), `schemas.test.ts` (REQ-3, REQ-13), `test-hooks.test.ts` (goals flag), `chat-metrics.test.ts` (REQ-8 hrefs; rows 237-250, 431-434 now expect `/settings#meta-de-peso`).
- **E2E, written first and shown red**, tagged `@metric-dials-goal` (a few `@smoke`), run with `npm run test:e2e:tag -- @metric-dials-goal`: `weight-goal-seed.spec.ts` (REQ-6: runs the seed block from `migration.sql` on the worker database against synthetic users, twice; deletes every row it created, the demo user's included, in `finally`), `weight-goal.spec.ts` (API through `request`, which the issue watcher does not see; UI with `page.clock.setFixedTime` for months; failures with `page.route` and `expectIssues`; server log through `serverLog()`; each test restores `users.weight_goal_kg`, the user's rows and `daily_logs` in `afterEach`), plus rewrites in `dashboard.spec.ts` (modal), `assistant-progress.spec.ts:69` and `assistant-a11y.spec.ts:1112` (href). Full suite once at the end against the T001 baseline.
- Each test cites `metric-dials-goal/REQ-n`; `node scripts/spec-check.mjs metric-dials-goal --tests` must pass.

## Risks

| Risk | Impact | Mitigation |
|---|---|---|
| `migrate dev` reports drift and offers a reset | Data loss if accepted | Never reset; fallback `migrate deploy`; dump first (STOP) |
| `db:generate` under the running :3000 server | Errors on :3000 until restart | Part of the STOP, with a warning; no code reads the model before it |
| Seed month from the database session (`current_date`) | Wrong month if the DB time zone is UTC and it runs in the last hours of a month | STOP checks `show timezone` and `current_date` first |
| Float rounding of tenths (74.45, 70.05) | Wrong refusal at the boundary | `toTenths` float-safe; unit cases for both values; SQL uses `numeric` |
| Seed proof writes rows for the demo user in the worker database | Other specs see a history row | The spec deletes every row it created in `finally` |
| Assistant navigation focuses `main h1` (`AssistantChat.tsx:129`), which scrolls | "Meta de peso" out of view (REQ-8) | Section placed first; e2e `toBeInViewport` at 1440×900 and 360×800; if it fails, focus the heading with `preventScroll` when the link has a hash (one line, still the assistant-data-scope focus rule) |
| Old modal edits the goal between the API and modal commits | Toast and 400 on :3000 | Two commits on the branch; REQ-13 behaviour; recorded above |
| Modal copy still says "Peso y meta" / "Registrar peso y meta" after "Meta (kg)" goes | Misleading title until US3 removes the modal | Kept as is (no approved wording; tests `assistant-a11y.spec.ts:522`, `theme-palette.spec.ts:119` use it); question for the user |
| W changes in another tab after the page loaded | Server refuses a save the form allowed | 400 → "No se pudo guardar tu meta", nothing changes (REQ-9 path) |
| `db:import -- --replace` truncates the history | Directions inferred | D9, accepted |

## Constitution check

- [x] 1 Tests: unit fail-first per rule; e2e written first and shown red; full suite at the end.
- [x] 2 Spec: REQ-1 to REQ-13 as approved; the interim modal copy is raised as a question, not changed.
- [x] 3 No speculative abstraction: no AppDb collection until a second reader (US4); one pure module with three callers (form, route, page).
- [x] 4 Dependencies: none.
- [x] 5 Secrets: none; `.env.local` untouched.
- [x] 6 Errors: 400 for refusals, logged 500s with the operation, client failures logged and toasted; the old `catch {}` in `Dashboard.saveWeight` goes away with the goal call.
- [x] 7 Small changes: one concern per commit (tasks.md commit points).
