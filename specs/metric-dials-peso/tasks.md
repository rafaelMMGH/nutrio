# Tasks: Metric dials, Peso

**Spec:** [spec.md](spec.md) v1.2 · **Decisions:** [decisions.md](decisions.md) · **Plan:** [plan.md](plan.md)

> Full lane only. Lite features keep their tasks inside `feature.md`.

Format: `- [ ] T### [P] [US#] Description, cites REQ-n (path/to/file)`
- Tests cite `metric-dials-peso/REQ-n` in the title or a comment; e2e titles carry `@metric-dials-peso` (or `@smoke`). New tests write screenshots only to `test-results/`.
- Tests first in every batch: the red tests are committed just before the code that turns them green (never the batch tip). E2E time uses `page.clock`, never real waits; respect the e2e lock; never `next build` in place.
- Commits are path-limited, one concern each (commit points below); each cites `US1 T### REQ-n`, listing every REQ its tasks cite in the footer.

## Approvals

- Database migration `prisma/migrations/<timestamp>_daily_log_replaced_weight` (adds the nullable `daily_logs.replaced_weight_kg double precision`; no data change), authorized by the user in spec v1.1 (D16) so the restore is verified on the server; applied with `npm run db:migrate` at T009 only after the user's yes at that stop, then `npm run db:generate`; suggested `pg_dump` first; never `prisma migrate reset` (fallback `npx prisma migrate deploy`).
- Storage hard rule, exception authorized by the user (spec v1.1 Approvals, D17): Deshacer hard-deletes today's `daily_logs` row only when the undone save created it and it holds nothing else (`daily_logs` has no `deleted_at` and is not in the Papelera), in the restore's single transaction; needed so the three read-only dials read "—" again (REQ-11).
- API contract change (spec Approvals, REQ-14): `PUT /api/daily-logs/{date}` accepts new weights only in 30–150 with one decimal at most (was 20–400; `null` still clears) and with a weight also returns `replaced_weight_kg` (additive). New `POST /api/daily-logs/{date}/weight-restore` `{ today, weight_kg }` for "Deshacer" (today only, 20–400, stored unchanged, 409 unless it is the value the row's latest weight write replaced).
- Amendment of `specs/assistant-data-scope/spec.md` REQ-19 (reached by direction, tenths, direction per `metric-dials-goal` REQ-7, no "Te faltan 0 kg"; version 1.9.1 → 1.10): authorized in this spec's Approvals (D15) and applied at T025, its own commit before the assistant code (T026). Aligning that file's stale link sentence and Decision ("both links go to `/` … weight popover") to the shipped behavior needs the user's yes at Gate 2; without it T025 leaves them.
- US2 adds no dependency, migration, env, CI or API-contract change (`/api/rag/chat` keeps its shape; only the weight answer follows the amended REQ-19).
- No new or upgraded dependency, no env or CI change. E2E full suite is local (T030): no push.

## Phase 1: Setup

- [x] T001 [setup] Baseline: `npm run check`; `npx playwright test tests/e2e/dashboard.spec.ts tests/e2e/dashboard-real-data.spec.ts tests/e2e/metric-dials.spec.ts tests/e2e/assistant-a11y.spec.ts tests/e2e/theme-palette.spec.ts tests/e2e/weight-goal.spec.ts` (respect the e2e lock); report the failing titles to the orchestrator, who records them in decisions.md ("Accepted with known issues") (no files changed)

## Phase 2: Foundational (blocks all stories)

None: the single detailed story builds its pieces in order.

## Phase 3: US1 (P1) Edit Peso on the dial

### Batch A: limits and steps, pure (~250 lines)

- [x] T002 [US1] Unit tests, red, cites REQ-3, REQ-4, REQ-6, REQ-7, REQ-8, REQ-9 (tests/unit/peso-logic.test.ts, tests/unit/dial-logic.test.ts)
  - `pesoLimits`: every REQ-4 example (no W no G 30–150; no W Aumentar 70 → 30–75, 148 → 30–150; Disminuir 70 → 65–150, 32 → 30–150; W 74.5 → 69.5–79.5; W 32 → 30–37; 148 → 143–150; 30 → 30–35 not widened; Aumentar 80 with W 74.5 → 69.5–85, W 82 → 77–87; Disminuir 70 with W 80 → 65–85, 68 → 63–73; W 33 Disminuir 32 → 30–38; W 25 → 30–35; 27 → 30–35; 25 Aumentar 70 → 30–75; 155 and 160 → 145–150) and W 74.45 → 69.5–79.5 (tenths). REQ-6: W 28.0 → 30–35, 25.0 Aumentar 70 → 30–75, 160.5 → 145–150, each with the needle clamped to the end.
  - `restingValue`: 50; 65 for Disminuir 70; 45 for Aumentar 40 (REQ-3). `pageStep`: 66–76 → 1.0, 30–35 → 0.5, 69.5–85 → 1.6, never below one step (REQ-7).
  - `savesNothing`: never moved; moved and back to the stored 71.0; stored 70.04 and end 70.0; no weight, moved, end 50.0 → saves; stored 28.0, needle 30, moved, end 30.0 → saves (REQ-9).
  - `createHold` under `mock.timers` (two uses: − and +): a press then hold for 1,050 ms gives 8 steps (0, 400, 500 … 1,000 ms); stops at the limit (REQ-8).
  - **Done** red for the missing functions.
- [x] T003 [US1] Limits, resting value, page step, no-op rule and hold, cites REQ-3, REQ-4, REQ-6, REQ-7, REQ-8, REQ-9 (src/components/nutrio/peso-logic.ts, src/components/nutrio/dial-logic.ts, src/components/nutrio/DetentDial.tsx)
  - Plan "Interfaces" `peso-logic.ts`; limits in integer tenths through `toTenths`; `DetentDial` `handleKeyDown` calls `pageStep` (same result as today). No React, `next/*` or Prisma imports in the logic file.
  - **Done** `npx tsx --test tests/unit/peso-logic.test.ts tests/unit/dial-logic.test.ts` green; `npm run check` green.

**Commit point A:** `US1 T002-T003 REQ-4: Peso limits, resting value, page step and hold`.

### Batch B: save timing, pure (~280 lines)

- [x] T004 [US1] Unit tests, red, cites REQ-5, REQ-9, REQ-11, REQ-12, REQ-16, REQ-17, REQ-18, REQ-21 (tests/unit/peso-logic.test.ts)
  - `createGesture` (`mock.timers`): steps at 0, 500, 1,000 ms → one commit at 1,600 ms; `release(73.4)` commits nothing, `settle(73.4)` commits once; `flush()` inside the pause commits at once, during a coast commits the release target; `savesNothing` cases commit nothing; `active` from the first step or pointer release until the commit, so limits stay frozen (REQ-5: W 80, Disminuir 70, a drag to 68 keeps 65–85 until the save).
  - `createWeightQueue` with a fake `save` (resolving `{ replaced_weight_kg }`) and `restore`: one request in flight, three gestures during it give two requests (REQ-17); the four REQ-17 outcomes (dial value and `confirmed`); a failure shows the "save" error and the dial keeps a newer pending value (REQ-12, REQ-17); Deshacer offered only after a success with nothing pending or in flight, closed when a newer save is sent; the undo body is `{ today, weight_kg }` with the latest success's `replaced_weight_kg`: 71.0 → 71.5 → 71.2 sends 71.5, overlapping 71.5 / 72.0 sends 71.5, no weight before sends `null`, stored 28.04 sends 28.04 (REQ-11); a successful undo sets the dial to the restored value, offers no toast and asks for the "Peso, 71.0 kg" announcement (REQ-11, REQ-21); a failed undo (a 500, and a 409) keeps the saved value, shows the "undo" error and offers no Deshacer (REQ-16); after the 409, `adopt(72.0)` while idle sets the dial and `confirmed` to 72.0, and `adopt` while a save is pending or in flight changes nothing (REQ-18).
  - **Done** red.
- [x] T005 [US1] Gesture grouping and save queue, cites REQ-5, REQ-9, REQ-11, REQ-12, REQ-16, REQ-17, REQ-18, REQ-21 (src/components/nutrio/peso-logic.ts)
  - Plan "Interfaces" `createGesture`, `createWeightQueue` (with `adopt`); no options beyond what the tile uses (constitution 3).
  - **Done** `npx tsx --test tests/unit/peso-logic.test.ts` green; `npm run check` green.

**Commit point B:** `US1 T004-T005 REQ-17: gesture grouping and save queue`.

### Batch C: replaced-weight column, weight API and verified restore (~350 lines)

- [x] T006 [P] [US1] Unit tests, red, cites REQ-14 (tests/unit/schemas.test.ts)
  - `dailyLogSchema`: 150.5, 29.9, 71.25, 28.0 rejected; 30.0, 150.0, 71.5 and `null` accepted; meals and water bodies unchanged. `weightRestoreSchema`: 28.0, 28.04, 20, 400 and `null` accepted; 19.9 and 500 rejected; malformed `today` rejected. The test "metric-dials-goal/REQ-13 … a daily log still accepts weight 20" becomes "metric-dials-peso/REQ-14 a daily log rejects weight 20" (that REQ deferred weight limits to this feature).
  - **Done** red.
- [x] T007 [P] [US1] API e2e, red, cites REQ-10, REQ-11, REQ-14, REQ-18 (tests/e2e/metric-dials-peso.spec.ts, tests/e2e/weight-goal.spec.ts)
  - `test.describe("API @metric-dials-peso")` through `request`, columns read with `sql()`: PUT of 71.5 with no row returns `replaced_weight_kg: null` and the row has `created_at = updated_at`; over 71.0 returns 71.0 and the column holds 71.0; a second save the same day overwrites, still one row (REQ-10). 150.5, 29.9, 71.25, 28.0 → 400 and nothing changed; 30.0 and 150.0 → 200; `null` clears and records the replaced weight. A meal PUT leaves the column unchanged.
  - Restore (REQ-14): `today` other than the date, 500 and 19.9 → 400, nothing changed; a value the row's latest weight write did not replace (71.0 → 71.5, then a restore of 70.0) → 409, nothing changed; no row → 409; a stored 28.0 then a save of 71.5 → a restore of 28.0 stores 28.0, and 28.04 stays 28.04; after a restore the column holds the replaced value (71.5), so a second restore of 71.0 → 409. Two tabs at the API (REQ-18, D18): 71.0, a save of 71.5 (A), then 72.0 (B); A's restore of 71.0 → 409, today stays 72.0. Delete (REQ-11, D17): a row the save created and nothing else touched → restore of `null` deletes it, `{ log: null }`; with a meal ticked after the save → row kept, weight `null`, meal kept; a pre-existing empty row (no weight) then a save → row kept with no weight.
  - Rewrite `weight-goal.spec.ts` "metric-dials-goal/REQ-13 the daily log still takes a weight of 20" → expects 400, cites `metric-dials-peso/REQ-14`. `afterEach` restores `daily_logs`.
  - **Done** `npm run test:e2e:tag -- "API @metric-dials-peso"` red.
- [x] T008 [US1] Prisma field and migration file, cites REQ-11, REQ-14 (prisma/schema.prisma, prisma/migrations/<YYYYMMDDHHMMSS>_daily_log_replaced_weight/migration.sql)
  - Plan "Data model": `replaced_weight_kg Float?` with its comment; folder named with the real creation time (later than `20261123113558`); DDL from the offline `migrate diff` against the HEAD schema copy in the scratchpad. No `db:migrate`, no `db:generate` here.
  - **Done** diff output equals migration.sql (one `ALTER TABLE … ADD COLUMN`); migration read by the reviewer before T009.
- [x] T009 [US1] **STOP: apply the migration to the real database, with the user's yes**, cites REQ-14 (no files)
  - Ask with plan "Running it": suggested `pg_dump`; `npm run db:migrate` (never accept or run a reset; fallback `npx prisma migrate deploy`; cancel if it asks to name a new migration); effect; undo. Then, and only then, `npm run db:generate`, warning that :3000 may need a restart. Nothing after this task runs before the yes.
  - **Done** `psql`: `daily_logs.replaced_weight_kg` exists, `double precision`, nullable, every row `null`; `_prisma_migrations` has the row; `npx tsc --noEmit` sees the field.
- [x] T010 [US1] Weight limit, the replaced weight and the restore route, cites REQ-10, REQ-11, REQ-14 (src/lib/validation/schemas.ts, src/app/api/daily-logs/[date]/route.ts, src/app/api/daily-logs/[date]/weight-restore/route.ts)
  - Plan "Interfaces": `GOAL_MIN`, `GOAL_MAX`, `isTenths` reused; PUT: lock, read, upsert in one transaction with one `now()`; restore: read, 409 checks and one guarded delete-or-swap in one transaction; zod 400 and 409 unlogged, other errors logged with the operation only and 500.
  - Callers: `grep -rn "daily-logs\|weight_kg" src scripts tests` and confirm no caller sends a weight outside 30–150 or with two decimals other than the old modal (removed in T014) and the two rewritten tests; list them in the batch report.
  - **Done** T006 and T007 green; `npm run check` green; no new failure in the T001 files. Interim on :3000 (plan "Order of commits"): the old modal still saves 30–150 and clears; other values get the 400 and its failure toast until T014.

**Commit points C:** `US1 T008-T009 REQ-14: daily_logs column for the weight a save replaced` (after T009), `US1 T006-T007 REQ-14: failing weight limit and restore tests`, `US1 T010 REQ-14: weights 30-150 in tenths and the verified Deshacer restore`.

### Batch D: the Peso dial replaces the gauge (~420 lines; one area, plus ~150 deleted)

- [x] T011 [US1] Unit tests, red, cites REQ-2, REQ-10 (tests/unit/metrics.test.ts, tests/unit/day-log-saves.test.ts)
  - metrics: "Peso uses the latest weight whatever the tab" (72.0 logged before the week, none since: 72.0 on the week tab, where today's code gives null); the `weight.ratio` assertions (≈ lines 29, 43, 50, 56) removed with the ratio. day-log-saves: a task passed to `run(date, …)` waits for the meal request already in flight for that date.
  - **Done** red for the two new cases.
- [x] T012 [US1] E2E, written first and shown red, and the rewrites the dial breaks, cites REQ-1, REQ-2, REQ-3, REQ-4, REQ-5, REQ-6, REQ-7, REQ-9, REQ-10, REQ-12, REQ-15, REQ-19 (tests/e2e/metric-dials-peso.spec.ts, tests/e2e/dashboard.spec.ts, tests/e2e/dashboard-real-data.spec.ts, tests/e2e/metric-dials.spec.ts, tests/e2e/assistant-a11y.spec.ts, tests/e2e/theme-palette.spec.ts)
  - `test.describe("Peso dial @metric-dials-peso")`: click and Enter on the tile open no dialog (REQ-1); W 72.0 logged ten days ago reads "72.0" and value text "72.0 kg" on every tab (REQ-2); no weight: "—", "Sin registro de peso", `aria-valuenow` 50, 65 with Disminuir 70, 45 with Aumentar 40 (REQ-3); slider min and max for W 74.5 without a goal, Aumentar 80 with W 82, Disminuir 70 with W 68, and a goal set by SQL with no history row (inferred direction) (REQ-4); W 28.0 → "28.0", 30–35, needle 30; 160.5 → "160.5", 145–150, needle 150 (REQ-6); at 66–76 from 71.0: ArrowUp ×5 → 71.5, PageUp → 72.0, PageDown → 70.0, Home 66.0, End 76.0; the wheel turns it only while focused; a double-click sends no request (REQ-7).
  - Saving: `@smoke` drag 71.0 → 71.5 and release → exactly one PUT of 71.5; a flick coasting to its notch sends nothing at release and one save when it settles; ArrowUp at 0, 500, 1,000 ms → one save at 1,600 ms; a release at the saved value sends nothing (REQ-9); 71.5 then 71.2 → one row holding 71.2 (REQ-10); W 80, Disminuir 70: a drag to 68 keeps 65–85 during the drag and gives 63–73 after the save (REQ-5); `@smoke` a failed save (`page.route` 500, `expectIssues`) returns the dial to 71.0, shows "No se pudo guardar tu peso. Intenta de nuevo.", keeps the limits and logs `save-weight` without "71.5" (REQ-12, NFR Privacy); Tab from the period tabs reaches the Peso slider (REQ-19).
  - Rewrites: `dashboard.spec.ts` Métricas test (Peso is a slider named "Peso", readout `—` or `N.N`), the modal test replaced by a dial save, the fit test counts four equal dial boxes (REQ-15), the empty-state check reads Peso's readout as `—` or `N.N` (the weight does not depend on the plan); `dashboard-real-data.spec.ts` `saveWeight` turns the knob with ArrowUp and waits for the PUT; `metric-dials.spec.ts` focus walk: read-only meters never focused, the Peso slider reached; `assistant-a11y.spec.ts` "Escape closes the dashboard weight popover…" removed and `theme-palette.spec.ts` "weight popover" entry removed (no popover, REQ-1), each with a comment citing `metric-dials-peso/REQ-1`.
  - **Done** `npm run test:e2e:tag -- "Peso dial @metric-dials-peso"` red; the rewritten tests red against the gauge.
- [x] T013 [US1] Dial events for the slider mode, cites REQ-5, REQ-7, REQ-9 (src/components/nutrio/DetentDial.tsx)
  - Plan "Interfaces" `DetentDial`: `onValueChange(value, source)`, `onRelease(target)`, `onSettle(value)`; the controlled-value effect skips during a pointer gesture, its settle and its coast. Read-only mode unchanged.
  - **Done** `npx tsc --noEmit`; `npx playwright test tests/e2e/metric-dials.spec.ts` no new failure against T001.
- [x] T014 [US1] Peso tile, weight saves and removal of the modal and the ring, cites REQ-1, REQ-2, REQ-3, REQ-4, REQ-5, REQ-6, REQ-9, REQ-10, REQ-12, REQ-15 (src/components/nutrio/PesoTile.tsx, src/components/nutrio/DataColumn.tsx, src/components/nutrio/Dashboard.tsx, src/components/nutrio/useDailyLogs.ts, src/components/nutrio/day-log-saves.ts, src/lib/metrics.ts, src/app/(dashboard)/page.tsx, src/components/nutrio/primitives.tsx, src/components/nutrio/primitives.css, src/components/nutrio/dashboard.css)
  - Plan "Peso tile" read side and limits; gesture and queue from `peso-logic.ts`; `useDailyLogs.saveWeight` through `run`, returning `replaced_weight_kg`; the page passes the latest history row and the tile uses `goalDirection`; `metrics.weight` is `{ current }` from the latest weight up to today; failure: revert, error toast, `[peso]` log. Deleted: `GaugeTile`, `WeightDialog`, `parseKg`, `percent`, `kg`, `Dashboard.saveWeight`, `RadialGauge`, `.nt-gauge*`, `button.nt-gauge-tile`, `.nt-gauge-value`, `.nt-weight-form`, `.nt-weight-error`. Breakpoints 937/938 only.
  - **Done** T011 and T012 green; `grep -rn "RadialGauge\|WeightDialog\|GaugeTile\|nt-gauge-value\|nt-weight-form" src tests` empty; `npm run check` green; no new failure in the T001 files. Interim on :3000: a save shows no confirmation until T016 (the next code commit); no − / + until T018.

**Commit points D:** `US1 T011-T012 REQ-1: failing Peso dial tests and rewrites`, `US1 T013 REQ-9: slider events for the dial`, `US1 T014 REQ-1: Peso edited on the dial; modal and ring removed`.

### Batch E: Deshacer toast and announcements (~330 lines)

- [x] T015 [US1] E2E, written first and shown red, cites REQ-9, REQ-11, REQ-16, REQ-18, REQ-21, REQ-22 (tests/e2e/metric-dials-peso.spec.ts)
  - `@smoke` a save of 71.5 shows "Peso guardado: 71.5 kg · Deshacer" in the polite live region, focus unchanged; with `page.clock`: gone at 8 s and "Deshacer" no longer offered; pointer on it from 5 s to 20 s → still shown at 20 s, gone at 23 s; Tab reaches "Deshacer" and the toast stays while focused; the next Tab moves forward in document order (no return loop); closing while focused puts focus on the Peso knob; Alt+T path asserted as the plan's known limit (REQ-9).
  - Deshacer (REQ-11): 71.0 → 71.5 → Deshacer → 71.0 and dial 71.0; no row today with 72.0 from earlier → no row today and dial 72.0; no weight ever → "—" at 50; 71.0 → 71.5 → 71.2 → Deshacer → 71.5; a stored 28.0 → 28.0; overlapping 71.5 / 72.0 → 71.5; no logs in the period → Adherencia, Calorías and Proteína read "—" again; after it the toast closes and no other toast shows. "Peso, 71.0 kg" is announced (REQ-21); a newer save replaces the toast (REQ-21); the needle glides to the restored value (REQ-22).
  - Failed Deshacer (`page.route` 500, `expectIssues`): today stays 71.5, the dial reads 71.5, "No se pudo deshacer. Intenta de nuevo." shows in place of the Deshacer toast, no "Deshacer" offered, `undo-weight` logged without "71.5" or "71.0" (REQ-16). Two tabs (REQ-18, D18; two pages of one context, today 71.0): A saves 71.5, B saves 72.0, A chooses Deshacer → the restore gets 409 (declared with `expectIssues`), today stays 72.0, A shows "No se pudo deshacer. Intenta de nuevo." with no "Deshacer" offered and its dial reads 72.0 once the refresh lands, B shows no error and stays at 72.0.
  - **Done** `npm run test:e2e:tag -- "@metric-dials-peso"` red for these rows.
- [x] T016 [US1] Deshacer toast, restore and the announcement, cites REQ-9, REQ-11, REQ-16, REQ-18, REQ-21, REQ-22 (src/components/nutrio/WeightToast.tsx, src/components/nutrio/PesoTile.tsx, src/components/nutrio/useDailyLogs.ts, src/components/nutrio/dashboard.css)
  - Plan "Toasts, focus and announcements": `toast.custom` with `dismissible: false` and `data-dismissible="false"` on its focusables; the inline 8 s pausable timer; focus to the knob on close; errors through `toast.error` with id `nt-weight-error`; `useDailyLogs.restoreWeight` applies the returned log or drops today's entry and throws on 400/409/500, then refreshes once the chain drains; the tile calls `queue.adopt(W)` when W changes (REQ-18 catch-up); the hidden `role="status"`.
  - **Done** T015 green; T012 still green; `npm run check` green.

**Commit points E:** `US1 T015 REQ-11: failing Deshacer and toast tests`, `US1 T016 REQ-11: Deshacer toast with pause, restore and announcement`.

### Batch F: − / +, touch, layout and focus (~300 lines)

- [x] T017 [US1] E2E, written first and shown red, cites REQ-8, REQ-13, REQ-15, REQ-19, REQ-20, REQ-22 (tests/e2e/metric-dials-peso.spec.ts)
  - At 66–76 from 71.0: + once → 71.1; + held 1,050 ms (`page.clock`) → 71.8 and one save 600 ms after release (REQ-8); held on to 76.0: + `aria-disabled="true"`, − enabled, focus still on + (not `<body>`); ArrowUp, PageUp and End change nothing; a drag past the end returns to 76.0 on release; below the limit + is enabled again; the same at 66.0 with − (REQ-20). − and + are at least 44×44px at 390 and 360 wide (REQ-8).
  - Touch context at 390×844: computed `touch-action` is `none` on the knob and not `none` on the card; a vertical swipe starting on the card outside the knob scrolls the page and sends no request (REQ-13).
  - Focus: at 1280×800 and at 390×844, from the period tabs Tab goes to "Bajar 0.1 kg", then the Peso knob, then "Subir 0.1 kg"; each focus indicator measures at least 3:1 against the tile in light and dark and lies inside the tile box (REQ-19).
  - Placement (REQ-19, D19): at 1280×800 and 938, − lies left of the dial box and + right of it, vertically overlapping it, and the dial's centre is the tile's centre within 2px; at 390 and 360, − and + lie below the dial, − left of +, each 44×44px.
  - Fit (REQ-15): at the five sizes no page scroll, no clipped card or tile, four equal dials (Peso's not shrunk by − and +); 390×844 and 937: 2×2, no tile scrolls or clips; 938: four across; 360 with W 150.0: "150.0" in full, − and + 44×44, no overlap between readout, buttons and line; 720×450 and 844×390 reflow to the compact grid with no horizontal scroll.
  - Glide (REQ-22): W 80, Disminuir 70, save 68: after about 100 ms the indicator's rotation lies strictly between the old and new angles, final after 2 s; under reduced motion final after one frame; a failed save glides back the same way.
  - **Done** `npm run test:e2e:tag -- "@metric-dials-peso"` red for these rows.
- [x] T018 [US1] − / + buttons and the Peso layout, cites REQ-8, REQ-13, REQ-15, REQ-19, REQ-20, REQ-22 (src/components/nutrio/PesoTile.tsx, src/components/nutrio/dashboard.css)
  - Plan "Peso tile" − / + and layout: one `createHold` per button; `aria-disabled` at the limits with activation ignored; DOM order −, dial, + (no `tabindex`, no CSS `order`); wide (`min-width: 938px`): grid `1fr var(--nt-dial-size) 1fr`, − left and + right of the centred dial inside the reserved 64px; compact (`max-width: 937px`): a row under the dial as wide as the dial, − under its minimum end and + under its maximum end, 44×44px; existing focus rule; no class named after a Tailwind utility.
  - **Done** T017 green; T012 and T015 still green; `npm run check` green.

**Commit points F:** `US1 T017 REQ-8: failing − / +, touch, layout and focus tests`, `US1 T018 REQ-8: − / + buttons and the Peso layout`.

### Batch G: overlapping saves, two tabs, leaving (~250 lines)

- [x] T019 [US1] E2E, cites REQ-9, REQ-17, REQ-18 (tests/e2e/metric-dials-peso.spec.ts)
  - In flight (first PUT held with `page.route`): turning to 72.0 shows 72.0 throughout; both succeed → 72.0 stored, one row; first fails and second succeeds → dial 72.0, stored 72.0, error toast; first succeeds and second fails → dial 71.5, stored 71.5, error toast; both fail → 71.0 (REQ-17). Two tabs (two pages of one context) with 71.0: A saves 71.5, then B 72.0 → stored 72.0; A shows 71.5 until its reload, then 72.0; no error in either (REQ-18).
  - Leaving: ArrowUp, then another app page opened 200 ms later → the PUT is sent at once; leaving during a coast sends the target; a failed flush shows no toast and logs `flush-weight` without the value (REQ-9, NFR Privacy).
  - The REQ-17 and REQ-18 rows exercise the queue already wired in T014: each is shown red once by breaking it temporarily (always revert on failure; no coalescing), noted in the batch report, then restored. The leave rows are red until T020.
  - **Done** leave rows red; overlap and two-tab rows shown red by breaking, then green.
- [x] T020 [US1] Flush on leaving, cites REQ-9 (src/components/nutrio/PesoTile.tsx, src/components/nutrio/useDailyLogs.ts)
  - Unmount and `pagehide` call `gesture.flush()`; that request uses `keepalive`; its failure is logged with `flush-weight` only, no toast.
  - **Done** T019 green; `npm run check` green.

**Commit points G:** `US1 T019 REQ-17: overlapping saves, two tabs and leave tests`, `US1 T020 REQ-9: send the pending weight when leaving`.

### Batch H: story checks

- [x] T021 [US1] Story checks, cites REQ-1, REQ-22 (no files)
  - `npm run test:e2e:tag -- @metric-dials-peso`; `npm run test:e2e:smoke`; `npm run check`; `node scripts/spec-check.mjs metric-dials-peso --tests --story US1` (REQ-1 to REQ-22 each cited by a test); no new failure in the T001 files. Screenshots of the Peso card at the five sizes, 390×844, 360×800 and dark into `test-results/` for the review. The full suite runs once for the feature, after US2.
  - **Done** all green.

**Done when:** US1 reviewed and committed.

## Phase 4: US2 (P3) The goal on the Peso card

Plan "US2: the goal on the Peso card". Commits cite `US2 T### REQ-n`.

### Batch I: reached rule, line rules and the assistant (~280 lines)

- [x] T022 [P] [US2] Unit tests, red, cites REQ-23, REQ-24, REQ-26 (tests/unit/weight-goal.test.ts, tests/unit/peso-logic.test.ts, tests/unit/chat-metrics.test.ts)
  - `goalReached`: lose 70 with 70.0, 68.0 and a stored 70.04 → true, 70.06 → false; gain 80 with 80.0, 81.0 → true, 79.9 → false; no goal, no direction or no weight → false (REQ-24, REQ-26). `goalGap`: 74.5/70 → 4.5; 80.0/70 → 10; 75.0/70.5 → 4.5; 79.9/80 → 0.1; 70.06/70 → 0.1; 71.3/70.1 → 1.2 exactly; 30.0/149.9 → 119.9 (NFR Precision).
  - `pesoLine`: every REQ-24 example as parts and link ("Meta 70 kg" + "faltan 4.5 kg", "faltan 10 kg", "Meta 70.5 kg", "Meta 80 kg" + "faltan 0.1 kg"; goal without weight → "Meta 70 kg" alone; reached → "Meta alcanzada" + link "Fijar nueva meta" for lose 70 with 70.0, 68.0, 70.04 and gain 80 with 80.0, 81.0; 70.06 → "faltan 0.1 kg"; no goal → link "Sin meta" alone); "Meta 149.9 kg" + "faltan 119.9 kg" (REQ-15). `goalMark` through `pesoLimits`: W 74.5, lose 70 → 70 (65–79.5); W 65 → 70, at the end (60–70); W 60 → null (55–65); no goal → null (REQ-23).
  - `chat-metrics.test.ts`: the rows "meta alcanzada once the progress … reaches 100%" and "just short … Te faltan 0 kg" are replaced by direction rows, the row passed through `ragAnswer(…, { weightGoalRow })`: first 60, now 80, lose 70 → "Te faltan 10 kg para tu meta de 70 kg."; gain 80 with 81.0 → "¡Ya alcanzaste tu meta de 80 kg!"; lose 70 with 70.04 → reached, 70.06 → "Te faltan 0.1 kg para tu meta de 70 kg."; lose 50 with 50.04 → reached (no "Te faltan 0 kg"); lose 65, first 65, now 66 → "Te faltan 1 kg" (the first weight no longer counts); a row whose goal differs from the active one → inferred direction. Rows seeded without a goal row keep their answers. Each cites `metric-dials-peso/REQ-26`.
  - **Done** red for the missing functions and the changed rows (the guard rows that already pass are noted).
- [x] T023 [P] [US2] Assistant e2e through the route, red, cites REQ-26 (tests/e2e/metric-dials-peso.spec.ts)
  - `test.describe("assistant @metric-dials-peso")`, seeds by SQL (`seedLogs`, `setGoals`, `setGoalRow`), answers through `ask(chatContext.request, "Mi peso")`: first 60 then 80 with a row (lose 70) → "Te faltan 10 kg para tu meta de 70 kg." (`@smoke`); gain 80 with 81.0 → "¡Ya alcanzaste tu meta de 80 kg!"; no goal → "No has fijado meta de peso."; lose 70 with 70.04 → reached; 70.06 → "Te faltan 0.1 kg para tu meta de 70 kg.". The route must read the row: the first and the 70.04 rows are red today (old ratio rule).
  - **Done** `npm run test:e2e:tag -- "assistant @metric-dials-peso"` red for those rows.
- [x] T024 [US2] Reached rule, distance, Peso line and goal mark rules, cites REQ-23, REQ-24, REQ-26 (src/lib/weight-goal.ts, src/components/nutrio/peso-logic.ts)
  - Plan "US2": `goalReached`, `goalGap` in tenths; `pesoLine` with numbers as `String(toTenths(x) / 10)`; `goalMark` ends included. No React, `next/*` or Prisma imports.
  - **Done** `npx tsx --test tests/unit/weight-goal.test.ts tests/unit/peso-logic.test.ts` green; `npm run check` red only for the T022 assistant rows.
- [x] T025 [US2] Amend `assistant-data-scope` REQ-19 to the direction rule, cites REQ-26 (specs/assistant-data-scope/spec.md)
  - REQ-19: "meta alcanzada" when the latest weight, rounded to tenths half up, is at or below the goal for Disminuir or at or above for Aumentar, direction per `metric-dials-goal` REQ-7 (latest history row, inferred without one), no goal no direction; the distance in tenths; the sentences on progress from the first weight, ratio ≥ 1, "start === goal" and "Te faltan 0 kg" removed (D10, D15). Version 1.9.1 → 1.10 and a change-log row citing `metric-dials-peso` REQ-26. The stale link sentence and Decision ("both links go to `/` … weight popover") only with the user's yes (tasks Approvals).
  - **Done** `node scripts/spec-check.mjs assistant-data-scope` 0 errors; no other REQ touched.
- [x] T026 [US2] The assistant counts the goal by direction, cites REQ-26 (src/app/api/rag/chat/route.ts, src/lib/domain/chat.ts, src/lib/domain/chat-metrics.ts, src/lib/progress.ts, tests/unit/progress.test.ts, tests/shared/progress-fixture.ts)
  - Plan "US2" Assistant: the route reads the latest row (`findMany` by `seq`, `latestRow`) inside its `try`; `ragAnswer` option `weightGoalRow` (default null) reaches `weightAnswer` through `BUILDERS`; `goalDirection` + `goalReached` / `goalGap` replace `ratio >= 1` and `Math.abs(latest − goal)`. `weightStats` loses `goal` and `ratio`; their asserts and the fixture's `ratio` and progress comments go with them (`assistant-parity.spec.ts` reads neither).
  - **Done** T022 and T023 green; `npm run check` green; `npx playwright test tests/e2e/assistant-progress.spec.ts tests/e2e/assistant-parity.spec.ts` no new failure against T001.

**Commit points I:** `US2 T022-T023 REQ-26: failing reached rule, Peso line and assistant tests`, `US2 T024 REQ-24: reached rule, distance, Peso line and goal mark rules`, `US2 T025 REQ-26: assistant-data-scope REQ-19 counts the goal by direction`, `US2 T026 REQ-26: the assistant counts the goal by direction`.

### Batch J: mark and line on the card (~300 lines)

- [x] T027 [US2] E2E, written first and shown red, cites REQ-15, REQ-23, REQ-24, REQ-25, REQ-26, REQ-27 (tests/e2e/metric-dials-peso.spec.ts)
  - `test.describe("Peso goal @metric-dials-peso")`, seeds by SQL. Mark (REQ-23): W 74.5, lose 70 → one `.nt-dial-mark`, its centre's angle from the dial centre that of 70 on 65–79.5 within 2° (`@smoke`); no goal → none; lose 70 with W 60 → none; with W 65 → at the maximum end, its box apart from the end-label boxes when they show.
  - Mark and links without colour (REQ-27): the mark is a filled path, not a `line` like the ticks; its fill measures ≥ 3:1 against the tile in light and dark; "Sin meta" and "Fijar nueva meta" are underlined links; a greyscale screenshot of the tile to `test-results/`.
  - Line (REQ-24): every REQ-24 example, read from `.nt-dial-line` (`@smoke` for "Meta 70 kg · faltan 4.5 kg"); 70.04 → readout "70.0" and "Meta alcanzada · Fijar nueva meta"; 70.06 → "70.1" and "faltan 0.1 kg"; goal set without weight → "Meta 70 kg"; no goal → "Sin meta". The line follows the saved weight: from 74.5, ArrowDown ×5 keeps "faltan 4.5 kg" during the 600 ms pause (`page.clock`) and reads "faltan 4 kg" after the save. "Sin meta" and "Fijar nueva meta" open `/settings` with "Meta de peso" in the viewport at 1440×900 and 360×800. Tab after "Subir 0.1 kg" reaches the link; its focus indicator ≥ 3:1 and inside the tile.
  - Agreement (REQ-26): for the T023 seeds the card reads "Meta 70 kg · faltan 10 kg", "Meta alcanzada", "Sin meta", "Meta alcanzada" (70.04) and "faltan 0.1 kg" (70.06), as the assistant does in T023.
  - Nothing on reaching (REQ-25): lose 70 with W 70.2, ArrowDown ×4 saves 69.8; `users.weight_goal_kg` stays 70, the goal-row count is unchanged, the line reads "Meta alcanzada" and no "%" shows in the tile.
  - Fit (REQ-15): gain 149.9 with W 30.0 at 360×800 shows "Meta 149.9 kg · faltan 119.9 kg" in full (two lines, no clip, apart from readout, − , + and label); the same seed at the five sizes keeps the existing fit checks (no page scroll, no clipped tile, four equal dials).
  - **Done** `npm run test:e2e:tag -- "Peso goal @metric-dials-peso"` red.
- [x] T028 [US2] Goal mark and Peso line, cites REQ-15, REQ-23, REQ-24, REQ-25, REQ-27 (src/components/nutrio/DetentDial.tsx, src/components/nutrio/detent-dial.css, src/components/nutrio/PesoTile.tsx, src/components/nutrio/dashboard.css)
  - Plan "US2" Mark and Line: `mark` prop drawn as a filled triangle outside the tick ring (read-only dials unchanged); `goalMark` over the applied `limits`; `pesoLine` with the saved W, parts in `nowrap` spans joined by " · ", `next/link` to `/settings#meta-de-peso`, Peso's line without `aria-hidden`; the card focus rule gains `a`. Breakpoints 937/938 only; no class named after a Tailwind utility.
  - **Done** T027 green; T012, T015, T017, T019 rows still green; `npx playwright test tests/e2e/metric-dials.spec.ts tests/e2e/dashboard.spec.ts tests/e2e/dashboard-real-data.spec.ts` no new failure against T001; `npm run check` green.

**Commit points J:** `US2 T027 REQ-24: failing goal mark and Peso line tests`, `US2 T028 REQ-24: goal mark and line on the Peso card`.

### Batch K: story checks and the feature's full suite

- [x] T029 [US2] Story checks, cites REQ-23, REQ-24, REQ-25, REQ-26, REQ-27 (no files)
  - `npm run test:e2e:tag -- @metric-dials-peso`; `npm run test:e2e:smoke`; `npm run check`; `node scripts/spec-check.mjs metric-dials-peso --tests --story US2` (REQ-23 to REQ-27 each cited by a test). Screenshots of the Peso card with a goal (mark and line) at the five sizes, 390×844, 360×800, dark and greyscale into `test-results/` for the final gate.
  - **Done** all green.
- [ ] T030 [US2] Full e2e suite once, after every review round of US2, cites REQ-1, REQ-27 (no files)
  - `npm run test:e2e` (3 workers; respect the e2e lock; never `next build` in place), the feature's one full run (constitution 1).
  - **Done** only T001's known failures remain (decisions.md "Accepted with known issues"); no `next dev` left on :3200+, no `*-e2e` database left.

**Done when:** US2 reviewed and committed.
