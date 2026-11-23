# Tasks: Metric dials, goal

**Spec:** [spec.md](spec.md) v1.0 · **Decisions:** [decisions.md](decisions.md) · **Plan:** [plan.md](plan.md)

> Full lane only. Lite features keep their tasks inside `feature.md`.

Format: `- [ ] T### [P] [US#] Description, cites REQ-n (path/to/file)`
- Tests cite `metric-dials-goal/REQ-n` in the title or a comment; e2e titles carry `@metric-dials-goal` (or `@smoke`).
- Commits are path-limited, one concern each (commit points below), never `specs/`; each cites `US1 T### REQ-n`, listing every REQ its tasks cite in the footer.

## Approvals

- Database migration `prisma/migrations/<timestamp>_weight_goal_months` (new table, seeds one row per user with a goal for the current month), applied with `npm run db:migrate` at T006 only after the user's yes; suggested `pg_dump` first; never `prisma migrate reset` (fallback `npx prisma migrate deploy`).
- `npm run db:generate` right after it, at the same stop: rewrites `src/generated/prisma` under the running :3000 server (the user may need to restart it).
- API contract change: `PUT /api/goals` goal range 20–400 → 30–150 in tenths, and a goal now needs a direction and a month (REQ-3, REQ-13; spec Approvals).
- **Pre-approved (Gate 2, 2026-11-23):** the API contract change. The migration and `db:generate` keep their own stop at T006 (the user said they would be asked then).
- No new or upgraded dependencies, no env or CI change. E2E full suite is local: no push.

## Phase 1: Setup

- [x] T001 [setup] Baseline: `npm run check`; `npx playwright test tests/e2e/dashboard.spec.ts tests/e2e/assistant-progress.spec.ts tests/e2e/assistant-a11y.spec.ts tests/e2e/theme-palette.spec.ts` (respect the e2e lock); report the failing titles to the orchestrator, who records them in decisions.md ("Accepted with known issues") (no files changed)

## Phase 2: Foundational (blocks all stories)

None: the single story builds its own pieces in order.

## Phase 3: US1 (P1) "Meta de peso" in Configuración

### Batch A: goal rules, pure (~300 lines)

- [x] T002 [US1] Unit tests, red, cites REQ-2, REQ-3, REQ-4, REQ-6, REQ-7, REQ-5 (tests/unit/weight-goal.test.ts)
  - `toTenths` 74.45 → 745, 70.04 → 700, 70.05 → 701; `isTenths` 70.5 yes, 70.55 no. `latestWeight`: 72.0 on Nov 3 and an empty weight on Nov 10 → 72.0; none → null. `latestRow`: Nov 2026 inserted before Oct 2026 → Nov (REQ-12 key). `inferDirection`: 70/74.5 lose; 80/74.5 and 74.5/74.5 gain; no W gain (REQ-6, REQ-7). `goalDirection`: matching row → row's; row (Nov, 70, lose) with goal 80, W 74.5 → gain; no row 70/74.5 → lose, W 69 → gain (flip); no goal with a row → null (REQ-5).
  - `validateGoal` with W 74.5: every REQ-3 example and exact text (lose 74.4 ok; lose 74.5 and 74.6; gain 74.6 ok; gain 74.5; 29.9; 150.1; 70.55); stored W 74.45 reads 74.5 in the message, lose 74.5 refused, 74.4 ok; no W: gain 40, gain 30, lose 150 ok; missing choice and missing number give both REQ-2 texts, choice first (REQ-11 order).
  - `inheritedNote`: row (Oct 2026, 70) with goal 70 on 1 Dec 2026 → "heredada de octubre"; (Oct 2025) on 15 Nov 2026 → "heredada de octubre de 2025"; same month → null; row goal ≠ active goal → null; no goal → null. `formatKg(74.45)` → "74.5", `formatKg(72)` → "72.0".
  - **Done** red for the missing module.
- [x] T003 [US1] Goal rules, cites REQ-2, REQ-3, REQ-4, REQ-5, REQ-6, REQ-7 (src/lib/weight-goal.ts)
  - Plan "Interfaces" `src/lib/weight-goal.ts`; Spanish month names; no React, Prisma or `next/*` imports.
  - **Done** `npx tsx --test tests/unit/weight-goal.test.ts` green; `npm run check` green.

**Commit point A:** `US1 T002-T003 REQ-3: goal rules (tenths, direction, validation, inherited note)`.

### Batch B: history table and migration (~250 lines)

- [x] T004 [US1] Seed proof e2e, red, cites REQ-6, REQ-12 (tests/e2e/weight-goal-seed.spec.ts, tests/e2e/assistant-helpers.ts)
  - `@metric-dials-goal`. Reads the text between `-- seed:begin` / `-- seed:end` of the newest `*_weight_goal_months/migration.sql`; synthetic users on the worker database (`sql()`): goal 70 / latest 74.5 → lose; 80 / 74.5 → gain; 74.5 / 74.5 → gain; goal with no weight → gain; 72.0 on Nov 3 then an empty weight on Nov 10 with goal 71 → lose; no goal → no row; soft-deleted user with a goal → row; goal 160 and 70.55 copied unchanged; a user with an existing row for the month (99, gain) unchanged. Month and year expected from the database's `current_date`. Runs the block twice: nothing changed or duplicated. `finally` deletes the synthetic users and every `weight_goal_months` row that did not exist before (the demo user's included).
  - Helpers: `removeUserRows` deletes the user's `weight_goal_months` rows before `users` (FK RESTRICT); add `goalRows()` / `setGoalRow()` / `clearGoalRows()` for later specs.
  - **Done** `npx playwright test tests/e2e/weight-goal-seed.spec.ts` red (no migration file).
- [x] T005 [US1] Model and migration file, cites REQ-6, REQ-12 (prisma/schema.prisma, prisma/migrations/<YYYYMMDDHHMMSS>_weight_goal_months/migration.sql)
  - Plan "Data model": folder named with the real creation time (later than `20261018120000`); DDL from the offline `migrate diff` against the HEAD schema copy in the scratchpad; CHECKs by hand; seed block with markers and `ON CONFLICT DO NOTHING`. No `db:migrate`, no `db:generate` here.
  - **Done** diff output equals the DDL part of migration.sql; T004 green (the e2e template applies migrations from the folder); `npx tsc --noEmit` clean; migration read by the reviewer before T006.
- [x] T006 [US1] **STOP: apply the migration to the real database, with the user's yes**, cites REQ-6 (no files)
  - Ask with plan "Running it": suggested `pg_dump`; `show timezone` and `current_date`; `npm run db:migrate` (never accept or run a reset; fallback `npx prisma migrate deploy`; cancel if it asks to name a new migration); effect; undo. Then `npm run db:generate`, warning that :3000 may need a restart. Nothing after this task runs before the yes.
  - **Done** `psql`: table, unique index, FK and both checks exist; one row for the current month per user with a goal, none without; `_prisma_migrations` has the row; `npx tsc --noEmit` sees `weightGoalMonth`.

**Commit point B** (after T006): `US1 T004-T006 REQ-6: weight goal history table with the month's seed`.

### Batch C: goal API, range and contract (~380 lines)

- [x] T007 [P] [US1] Unit tests, red, cites REQ-3, REQ-13 (tests/unit/schemas.test.ts, tests/unit/test-hooks.test.ts)
  - `goalsSchema`: save with direction, year, month: 20, 29.9, 150.1, 70.55 rejected; 30, 150, 70.5 accepted; goal without direction, without year or without month rejected; month 0, 13, 1.5 and year 1.5 rejected; removal `{ weight_goal_kg: null }` accepted; `{ activity_goal_days: 3 }` alone accepted; `dailyLogSchema` still accepts weight 20 (REQ-13). `testHooks`: `x-e2e-fail: goals` sets the goals flag only with `E2E_HOOKS=1` and not in production; `x-e2e-fail: chat` unchanged.
  - **Done** red.
- [x] T008 [P] [US1] API e2e, red, cites REQ-2, REQ-3, REQ-5, REQ-7, REQ-12, REQ-13 (tests/e2e/weight-goal.spec.ts)
  - `test.describe("API @metric-dials-goal")` through `request.put("/api/goals")`: save writes `users.weight_goal_kg` and one row for the sent month (REQ-2); same month replaces (still one row); removal clears the goal, keeps rows, writes none (REQ-5); W 74.5: lose 74.6 → 400, nothing changed (REQ-3); 20 and 70.55 with direction and month → 400; goal without direction → 400; month 13 → 400 (REQ-13); no weight: gain 30 saves; two overlapping saves → one row whose goal equals the active goal (spec edge case); user B (created by SQL, W 80) untouched when A saves, and A with no weights saves gain 40 (REQ-12); PUT `/api/daily-logs/<today>` with weight 20 still 200 (REQ-13); after a save, `/api/rag/chat` "¿Cuál es mi meta?" says "Tu meta de peso es 70 kg." (REQ-7); `x-e2e-fail: goals` → 500 and `serverLog()` shows `[api/goals]` with `save-goal` and no "70". `afterEach` restores the goal, rows and logs.
  - **Done** `npm run test:e2e:tag -- @metric-dials-goal` shows these red.
- [x] T009 [US1] Goal write, cites REQ-2, REQ-3, REQ-5, REQ-12, REQ-13 (src/lib/validation/schemas.ts, src/app/api/goals/route.ts, src/lib/domain/queries.ts, src/lib/server/test-hooks.ts)
  - Plan "Interfaces" `PUT /api/goals`: session user only; `needs.weightGoal`; `validateGoal` with `latestWeight`; one transaction, user update first; removal writes no row; 400 unlogged, 500 logged with the operation only.
  - **Done** T007 and T008 green; `npm run check` green. Interim on :3000: the modal's goal edit now gets the failure toast (plan "Order of commits") until T013.

**Commit point C:** `US1 T007-T009 REQ-13: goal API takes a direction and month, 30-150 kg in tenths`.

### Batch D: Meta de peso in Configuración (~450 lines; tests and code in one area)

- [ ] T010 [US1] UI e2e, red (in-flight buttons asserted as `aria-disabled="true"` with activation doing nothing, REQ-11), cites REQ-1, REQ-2, REQ-3, REQ-4, REQ-5, REQ-7, REQ-9, REQ-10, REQ-11 (tests/e2e/weight-goal.spec.ts)
  - `test.describe("Meta de peso @metric-dials-goal")` on `/settings`: `@smoke` W 74.5 and no goal: "Tu peso actual: 74.5 kg", empty fields, group "Objetivo" by role (REQ-1); no weight: "Aún no registras tu peso."; `@smoke` save Disminuir 70 with `page.clock.setFixedTime` in Nov 2026 → "Meta guardada" in the polite live region, focus still on "Guardar meta", one (2026, 11, 70, lose) row (REQ-2, REQ-11); then Aumentar 80 → still one row. Refusals: both empty → two inline texts, focus on the choice; W 74.5 Disminuir 74.6 → text under "Meta (kg)", `aria-describedby`, focus there, cleared on change; 29.9, 150.1, 70.55 texts (REQ-3). Inherited: row (Oct 2026, 70, lose) with goal 70, clock 1 Dec 2026 → 70, Disminuir, "heredada de octubre", no December row; save 66 → December row, note gone; row Oct 2025 on 15 Nov 2026 → "heredada de octubre de 2025" (REQ-4). Goal 70 by SQL with no row, W 74.5 → Disminuir checked; goal 80 → Aumentar (REQ-7). "Quitar meta": "Meta quitada", fields empty, row kept, button `aria-disabled` and still focused; disabled with no goal (REQ-5). Failed save and removal via `page.route` (500), declared with `expectIssues`: goal and rows unchanged, fields kept, failure toasts, console error with `[meta-de-peso]` and `save-goal` / `remove-goal` and without "70" (REQ-9, REQ-10, NFR Privacy). A held request: both buttons disabled, enabled after (REQ-11). Keyboard: Tab reaches the radios, field and buttons with a visible focus. `afterEach` restores the goal, rows and logs.
  - **Done** `npm run test:e2e:tag -- "Meta de peso"` red.
- [ ] T011 [US1] Form and page, cites REQ-1, REQ-2, REQ-3, REQ-4, REQ-5, REQ-9, REQ-10, REQ-11 (src/components/settings/WeightGoalForm.tsx, src/components/settings/weight-goal.css, src/app/(dashboard)/settings/page.tsx)
  - Plan "Interfaces" Meta de peso: `article.card#meta-de-peso` above the `.split`; page loads `loadFor(user, "settings", "weightGoal")` and the user's rows ordered by `seq`; rules only from `weight-goal.ts`; `aria-disabled` buttons; breakpoints 937/938 only; plain CSS with existing tokens.
  - **Done** T010 green; `npm run check` green; screenshot of the section at 1440×900 and 360×800 in `test-results/` for review.

**Commit point D:** `US1 T010-T011 REQ-1: Meta de peso in Configuración`.

### Batch E: the modal no longer edits the goal (~80 lines)

- [ ] T012 [US1] E2E, red, cites REQ-7, REQ-13 (tests/e2e/dashboard.spec.ts)
  - Extend "Peso gauge opens the weight editor" (≈744): the dialog has "Peso de hoy (kg)" and no "Meta (kg)"; saving a weight sends no `/api/goals` request (`page.on("request")`); comment `metric-dials-goal/REQ-7`.
  - **Done** red.
- [ ] T013 [US1] Modal without "Meta (kg)", cites REQ-7 (src/components/nutrio/DataColumn.tsx, src/components/nutrio/Dashboard.tsx)
  - `WeightDialog` drops the goal field and prop; `onSaveWeight(weight)`; `Dashboard` uses the `weightGoal` prop directly and loses the goal call and its `catch {}`. Title, description and "Registrar peso y meta" unchanged unless the user decides otherwise (plan Risks).
  - **Done** T012 green; `npx playwright test tests/e2e/dashboard.spec.ts tests/e2e/assistant-a11y.spec.ts tests/e2e/theme-palette.spec.ts` no new failures against T001; `npm run check` green.

**Commit point E:** `US1 T012-T013 REQ-7: the weight modal no longer edits the goal`.

### Batch F: assistant link (~120 lines)

- [ ] T014 [US1] Tests, red, cites REQ-8 (tests/unit/chat-metrics.test.ts, tests/e2e/assistant-progress.spec.ts, tests/e2e/assistant-a11y.spec.ts, tests/e2e/weight-goal.spec.ts)
  - Unit: "Fijar mi meta" → `/settings#meta-de-peso` in the weight and goals answers (≈237-250, 431-434); "Registrar mi peso" stays `/`. E2E: `assistant-progress.spec.ts:69` and the `assistant-a11y.spec.ts:1112` loop use the new href; `weight-goal.spec.ts` `@smoke`: no goal, ask "¿Cuál es mi meta?" in the real assistant, choose "Fijar mi meta" → URL `/settings#meta-de-peso` and "Meta de peso" `toBeInViewport()` at 1440×900 and 360×800; "Registrar mi peso" opens `/`.
  - **Done** red.
- [ ] T015 [US1] Assistant link, cites REQ-8 (src/lib/domain/chat-metrics.ts)
  - `link("Fijar mi meta", "/settings#meta-de-peso")` at both places. Only if the in-view check fails: the `preventScroll` change in `AssistantChat.tsx` from plan Risks, with its own test line and a note to the orchestrator (assistant-data-scope focus rule).
  - **Done** T014 green; `npm run check` green.

**Commit point F:** `US1 T014-T015 REQ-8: Fijar mi meta opens Meta de peso`.

### Batch G: story checks

- [ ] T016 [US1] Feature e2e and spec checks, cites REQ-1, REQ-13 (no files)
  - `npm run test:e2e:tag -- @metric-dials-goal`; `npm run test:e2e:smoke`; `npm run check`; `node scripts/spec-check.mjs metric-dials-goal --tests` (every REQ-1 to REQ-13 cited by a test).
  - **Done** all green.
- [ ] T017 [US1] Full e2e once, cites REQ-1, REQ-13 (no files)
  - `npm run test:e2e` (3 workers, foreground, respect the lock) after all review rounds; compare with T001's known failures.
  - **Done** no failure beyond T001's list.

**Done when:** US1 reviewed and committed.
