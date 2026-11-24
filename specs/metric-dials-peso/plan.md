# Plan: Metric dials, Peso

**Spec:** [spec.md](spec.md) v1.0 (approved, Gate 1, 2026-11-23) · **Decisions:** [decisions.md](decisions.md) · **Tasks:** [tasks.md](tasks.md) · **Version:** 1.0

> Budget: ~150 lines. The *how*; the *what* is in the spec. Starts from `specs/metric-dials/plan.md` (US3, US4 parts), re-checked against the code of 2026-11-23: the dial already has a slider mode (pointer, keys, wheel, PageUp step, rescale glide), the modal holds only "Peso de hoy (kg)", the goal history and `goalDirection` exist, the dashboard page does not read the history yet. US1 is detailed; US2 is planned when it is detailed.

## Approach

Pure rules first, UI second, as `mark-logic.ts` and `dial-logic.ts` do: every rule the spec's Test expectations list lives in `src/components/nutrio/peso-logic.ts`, which unit tests import without React (timers through `node:test` `mock.timers`, precedent `mark-logic.test.ts`). One caller each (the Peso tile, the toast); they are separate functions only so the fail-first tests can reach them (constitution 3).

- **Weight saves are not optimistic in the logs.** The dial shows the value being turned; the day logs, and with them W, the limits and the other three readouts, change only when the server confirms. That gives REQ-5 (limits only after a save), REQ-12 (a failure leaves the limits unchanged) and REQ-11 (after Deshacer every readout is as before) without extra state. Meal saves keep today's optimistic path.
- **Same request chain as the meals.** `createDaySaves` (`day-log-saves.ts`) already runs one request per date at a time; it exposes that chain as `run(date, task)` and the weight requests go through it, so a weight PUT and a meal PUT on a new day never race to create the row (unique index).
- **Direction on the client.** The dashboard page reads the latest history row as the settings page does (two lines, no new module) and passes it; the tile computes `goalDirection(goal, row, W)` from `weight-goal.ts` with the confirmed W, so it follows `metric-dials-goal` REQ-7 after every save without a reload.
- **Order of commits** (tasks.md): rules → save timing → server → the dial replaces the gauge (modal and ring deleted in the same commit, since nothing uses them after it) → − / + and layout → overlap and leaving → Deshacer. Interim on :3000: after the server batch the old modal still saves, but a value outside 30–150 or an empty field gets the 400 and the generic toast (the spec's out-of-date-page case) until the next batch removes the modal; after the dial batch a save shows no confirmation until the Deshacer batch, and − / + arrive one batch later. Each window is a few commits on the branch.

## Components

| Component | Change | Files |
|---|---|---|
| Peso rules | new | src/components/nutrio/peso-logic.ts; `pageStep` moved into src/components/nutrio/dial-logic.ts |
| Dial events | modified | src/components/nutrio/DetentDial.tsx |
| Peso tile | new | src/components/nutrio/PesoTile.tsx (dial, − / +, gesture, queue, live region) |
| Deshacer toast | new | src/components/nutrio/WeightToast.tsx |
| Data column | modified | src/components/nutrio/DataColumn.tsx (PesoTile replaces `GaugeTile`; `WeightDialog`, `parseKg`, `percent`, `kg` deleted), Dashboard.tsx (weight props, `saveWeight` deleted), useDailyLogs.ts (`saveWeight`, `restoreWeight`), day-log-saves.ts (`run`), dashboard.css, primitives.tsx/.css (`RadialGauge`, `.nt-gauge*` deleted) |
| Metrics | modified | src/lib/metrics.ts: `weight.current` is the latest weight up to today whatever the tab; `ratio` and the `weightGoal` input go with their only reader, the gauge |
| Page | modified | src/app/(dashboard)/page.tsx (latest history row) |
| Weight API | modified / new | src/lib/validation/schemas.ts, src/app/api/daily-logs/[date]/route.ts, src/app/api/daily-logs/[date]/weight-restore/route.ts |

## Data model

No schema change, no migration. `daily_logs` has no `deleted_at` and is not in the Papelera. **One deliberate exception to soft delete** (Approvals): a Deshacer of the save that created today's row deletes that row when it holds nothing else (no meal, no water, not exercised), so Adherencia, Calorías and Proteína read "—" again (REQ-11); otherwise only the weight is cleared.

## Interfaces

- **`PUT /api/daily-logs/{date}`** (session user; date from the URL, the browser's day, D11): `weight_kg` is a number in 30–150 with one decimal at most (`GOAL_MIN`, `GOAL_MAX`, `isTenths` from `weight-goal.ts`: the same absolute range, D3); 150.5, 29.9, 71.25, 28.0 → 400 (REQ-14). `null` is no longer accepted on a plain save (no screen sends it once the modal is gone; clearing is Deshacer's). With `weight_kg` in the body the route reads the row and upserts in one `prisma.$transaction` and returns `previous: { had_record, weight_kg }` (the stored number, unrounded) beside `log`. Meal and water bodies unchanged. Errors: `ZodError` → 400 unlogged; anything else → `console.error("[api/daily-logs]", { op: "save-day-log" }, error)` and 500 (today every error is a silent 400; constitution 6).
- **`POST /api/daily-logs/{date}/weight-restore`** (REQ-14): `{ today: "YYYY-MM-DD", had_record: boolean, weight_kg: number | null }`. Rejected: `today !== date` (the toast outlived the day), `weight_kg` outside 20–400, `had_record: false` with a number. No decimal check; the number is stored unchanged (28.04 stays 28.04). `had_record: true` → upsert of the weight; `had_record: false` → one `deleteMany` where user, date, `meals_done = '{}'`, `water_glasses = 0`, `exercised = false`; if it deleted nothing, `updateMany` sets `weight_kg = null` (a meal ticked meanwhile in another tab keeps the row). Returns `{ log }` or `{ log: null }`. Errors as above with `op: "restore-weight"`.
- **Not enforceable on the server:** that the restored value is what the row held before the undone save (storing undo state needs a column, and the spec has no migration). The client sends exactly the `previous` its PUT returned; the server enforces day, bound and shape. Recorded under Risks and Open questions.
- **`peso-logic.ts`** (pure): `pesoLimits(W, G, direction)` (the REQ-4 table in integer tenths via `toTenths`, so every notch is a tenth and every save passes the server: W 74.45 → 69.5–79.5; clamp 30–150; widen to 30–35 or 145–150 only below 5 kg); `restingValue(limits)` (50 clamped, REQ-3); `savesNothing({ moved, end, saved })` (never moved, or the end equals the saved weight in tenths; no weight and moved: 50.0 is saved; stored 28.0 with the needle at 30 and moved: 30.0 is saved); `createHold(step)` (step now, then at 400 ms and every 100 ms; stops when `step` reports the limit); `createGesture({ commit })` with `step(v)` (keys, wheel, − / +: 600 ms after the last), `release(target)` (pointer: nothing yet), `settle(v)` (commit), `flush()` (pending or coast target at once), `active` (limits frozen while true, REQ-5); `createWeightQueue({ save, restore })`: one request in flight, a newer value replaces the pending one (REQ-17: one further save); tracks `confirmed` and the `previous` of the latest success; on a failure the dial returns to `confirmed` only when nothing newer is pending or in flight; Deshacer is offered for a success with nothing pending or in flight, and sending a newer save closes it; `undo()` restores that `previous`; `createPausableTimer(8000)`.
- **`dial-logic.ts`**: `pageStep(min, max, step)` = max(step, a tenth of the scale rounded to the step), today inline in `DetentDial` `handleKeyDown`; moved so REQ-7 has a unit test.
- **`DetentDial`** (slider mode only; read-only mode unchanged): `onValueChange(value, source: "pointer" | "step")`; new `onRelease(target)` from `handlePointerUp` (settle notch, or the flick's projected notch; pointer cancel and lost capture take the same path) and `onSettle(value)` from that animation's `onComplete` (also with reduced motion). The controlled-value effect skips while a pointer gesture or its settle or coast runs: the tile sets `value` from every change, and without the guard each notch crossed while coasting would restart a glide and stop the coast. − / + change `value` through the prop (a short glide, no change event); the tile tells the gesture itself. No double-click handler exists, so nothing resets (REQ-7).
- **`useDailyLogs`**: `saveWeight(date, kg, { keepalive })` → `{ previous }`, writes only the weight into that date's log after success, throws on failure (no generic toast); `restoreWeight(date, body)` applies the returned log, or removes the date's entry for `log: null`. Both through `run` and `tracked` (refresh once the chain drains).

## Peso tile

- **Read side:** W = `metrics.weight.current`; readout `formatKg` of the turning value, else of W ("28.0" for a stored 28.0 with the needle at 30, REQ-6), "—" before the first weight; value text "71.5 kg" or "Sin registro de peso"; visible name "Peso (kg)" (aria-hidden), accessible name "Peso" from a visually hidden label; end labels by `showEndLabels` like the other tiles. The empty `.nt-dial-line` stays (30px reserved) so US2's line adds no height.
- **Limits** `pesoLimits(W, G, direction)` recomputed only while `gesture.active` is false; otherwise the last applied ones stay (REQ-5). Rescale and every programmatic move glide with the dial's existing mechanism (REQ-22; Motion values, which Playwright's clock drives: `metric-dials` plan "Clock check (T003)").
- **− / +** (`<button>` with `aria-label` "Bajar 0.1 kg" / "Subir 0.1 kg"): pointer down starts `createHold`, up, leave and cancel stop it; Enter and Space give one step. At a limit `aria-disabled="true"` and activation ignored, never the `disabled` attribute, which drops focus to `<body>` (REQ-20). `touch-action: manipulation`, no text selection or callout on long press.
- **Layout (REQ-15, REQ-19):** wide: − and + (28px) in a row to the right of the dial, in the 64px every tier already reserves (`--nt-dial-size: … 100cqi - 64px`), so the four dials stay equal and the visual order is knob, −, +; the Peso dial sits 32px left of its tile's centre (Open questions). Compact (`max-width: 937px`): a row under the dial, 44×44px each (2 × 44 + 8 fits the 112px content of a 360px tile). Focus ring: the card's existing white rule (`.nt .nt-metrics :is(button, [role="slider"]):focus-visible`), with room inside the tile padding. "390×844, no vertical scrollbar" is read as no tile or card scrolling or clipping: the compact page scrolls today (`metric-dials` REQ-45).
- **Leaving (REQ-9):** on unmount (another page of the app) and on `pagehide`, `gesture.flush()`; that request uses `fetch(…, { keepalive: true })`, and its failure is only logged (no toast: the tile is gone).

## Toasts, focus and announcements (sonner 2.0.7, read in node_modules)

- **Deshacer toast:** `toast.custom(<WeightToast/>, { id: "nt-weight-saved", duration: Infinity, dismissible: false })`, a new save updating it in place (REQ-21). Its focusables carry `data-dismissible="false"`: sonner's list `onFocus` returns early for them (`index.mjs:1121-1122`), so it records no element to send focus back to, and Tab leaves the toast forward in document order with no loop. `WeightToast` runs `createPausableTimer(8000)`, paused on `pointerenter`/`focusin` and resumed on `pointerleave`/`focusout`, and dismisses itself at expiry; when it closes with focus inside, focus goes to the Peso knob. "Deshacer" is a real button, reached by Tab (it sits at the end of the document) or Alt+T.
- **Errors** are the app's normal `toast.error(text, { id: "nt-weight-error" })` (polite live region): "No se pudo guardar tu peso. Intenta de nuevo." and, after `toast.dismiss("nt-weight-saved")`, "No se pudo deshacer. Intenta de nuevo." (REQ-16). A later success never dismisses an error about an earlier save (REQ-17).
- **After a successful Deshacer:** the toast closes, no toast shows, and a visually hidden `role="status"` in the tile says "Peso, 71.0 kg" (REQ-21).

## Logging and privacy

`[peso] { op: "save-weight" | "undo-weight" | "flush-weight" }` with the error object; `[api/daily-logs] { op }` on the server. Never a body, weight or goal (NFR Privacy). E2E asserts the operation name appears and "71.5" / "71.0" do not.

## Dependencies

| Dependency | Reason | Needs approval |
|---|---|---|
| none (`motion` 14.14.0 and `sonner` 2.0.7 are installed) | | |

## Testing strategy

- **Unit, fail-first** (`npx tsx --test tests/unit/<file>.test.ts`, then `npm run test:unit`): `peso-logic.test.ts` (new: REQ-3 to 9, 11, 12, 16, 17, 21), `dial-logic.test.ts` (`pageStep`), `schemas.test.ts` (REQ-14), `metrics.test.ts` (REQ-2), `day-log-saves.test.ts` (`run` keeps a weight request behind a meal request of the same date).
- **E2E, written first and shown red**, in `tests/e2e/metric-dials-peso.spec.ts`, titles tagged `@metric-dials-peso` (a few `@smoke`), each citing `metric-dials-peso/REQ-n`; run with `npm run test:e2e:tag -- @metric-dials-peso`. API rows through `request`; failures injected with `page.route` and declared with `expectIssues`; held requests for the in-flight cases; two pages of one context for two tabs; time with `page.clock` (600 ms, 1,050 ms hold, 8 s, the 5–20 s hover, glide sampling); touch with a touch-enabled context at 390×844; every test sets its data by SQL and restores it in `afterEach`. Screenshots only to `test-results/`.
- **Rewrites** the dial breaks: `dashboard.spec.ts` (Métricas tiles, the modal test, the fit test's three dial boxes, the empty state), `dashboard-real-data.spec.ts` (`saveWeight` helper through the dial), `metric-dials.spec.ts` (the focus walk now reaches the Peso slider), `assistant-a11y.spec.ts` (the weight popover test is removed: no popover), `theme-palette.spec.ts` (its "weight popover" entry is removed).
- Each batch: `npm run check` and the batch's e2e; the story: tag run, smoke, `node scripts/spec-check.mjs metric-dials-peso --tests --story US1`. The full suite runs once per feature, after US2.

## Risks

| Risk | Impact | Mitigation |
|---|---|---|
| A coast killed by the controlled-value effect | Flicks stop at the first notch | Effect skips during the gesture; e2e flick row (one save at settle) |
| Restore value not provable on the server | A crafted request could store any 20–400 number for today | Single-user app, own data only; day, bound, shape enforced; Open questions |
| Hard delete of an empty daily log | Exception to soft delete | One conditional statement; e2e with a meal ticked keeps the row; Approvals |
| Sonner's `data-dismissible` early return changes | Focus loop in the Deshacer toast | Lockfile pins 2.0.7 (`package.json` has `^2.0.7`; upgrades need the user's yes); e2e Tab walk |
| Alt+T then Tab out of the toast list | Focus returns once to where it was before Alt+T (sonner's `<ol>` cannot be marked) | Known limit, one return, no loop; asserted as is |
| Plain error toasts keep sonner's focus return | Same as every other toast in the app | Not changed here (lean); noted |
| Two tabs read the same `previous` | Deshacer in one tab follows last write wins | Accepted (REQ-18) |
| The 600 ms save lost when the tab closes | Weight not saved | `pagehide` flush with `keepalive`; e2e for in-app navigation; tab close is best effort |
| 28px − / + at 1280×768 (D = 61) | Clipped row | The 64px reservation was measured with them (`metric-dials` plan T005); five-size e2e |

## Constitution check

- [x] 1 Tests: unit fail-first per rule; e2e written first and shown red; the dial-event commit is proven by its batch's e2e, written before it; rows that pass on arrival (overlap, two tabs) are shown red once by breaking the queue.
- [x] 2 Spec: REQ-1 to REQ-22 as approved; the readings (390×844, − / + placement, restore limit, no null on plain saves) are raised, not decided silently.
- [x] 3 No speculative abstraction: `peso-logic.ts` holds single-caller pure functions for the tests (precedent `mark-logic.ts`); no shared hook, no new module for the two-line history read.
- [x] 4 Dependencies: none.
- [x] 5 Secrets: none; `.env.local` untouched.
- [x] 6 Errors: route errors logged with the operation; client failures toasted and logged; the flush failure logged; the daily-logs route stops turning every error into a silent 400.
- [x] 7 Small changes: one concern per commit (tasks.md commit points).

## Open questions

- − / + to the right of the dial on wide (visual order knob, −, +, as REQ-19 asks), with the Peso dial 32px off its tile's centre; flanking it (−, knob, +) would centre it but break REQ-19's order.
- The restore cannot prove "what the row held before" without a column (migration); proposed: accept the limit.
- A plain save stops accepting `null` (part of the API contract change).
