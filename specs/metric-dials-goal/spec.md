# Spec: Metric dials, goal

**Lane:** full
**Status:** implemented (merged to main locally 2026-11-23)
**Version:** 2.0 · **Branch:** feature/metric-dials-goal · **Owner:** Rafael Martinez

> Budget: ~150 lines. Second of three features split from `specs/metric-dials/spec.md` (US2 "Meta de peso"; US1 is built). UI copy is quoted in Spanish (Mexico). W = the latest saved weight, G = the active goal. "The modal" is today's weight dialog.

## Overview

> Since v2.0 the goal is edited on `/perfil` and saved with the rest of the profile (`profile` REQ-9 to REQ-14). Where the texts below say Configuración as the place before v2.0, read the requirements: they are current.

Today the only place to set the weight goal is the "Meta (kg)" field inside the weight modal, with no direction and no history, and the server accepts goals from 20 to 400 kg. This feature adds a "Meta de peso" section to Configuración where the user sets a goal in kilograms (30–150, 0.1 steps) and a direction (Aumentar or Disminuir), keeps a per-month history of goals, and can remove the goal. `users.weight_goal_kg` stays the active goal that the dashboard and the assistant read. The assistant's "Fijar mi meta" opens the new section. The history table needs a database migration, which lands together with the code and runs only with the user's explicit yes.

## Goals / Non-goals

- Goal: set, replace and remove the weight goal in Configuración with a direction, validated against the latest weight, in the form and on the server.
- Goal: keep one history row per user and month (goal and direction), never deleted.
- Goal: every existing reader of the active goal keeps its old value and meaning.
- Non-goal: showing past months' goals (rows are kept, not displayed).
- Non-goal: the Peso dial, its limits, and the goal mark or line (see Out of scope).

## Out of scope (later features, in `specs/metric-dials/spec.md`)

- US3 "Edit Peso on the dial" (REQ-19 to REQ-33, 39 to 41, 49 to 52 there): the modal is removed and weight limits (30–150 in 0.1 steps for weights) start there. Until then the modal still saves a weight in 20–400 and, from this feature, no longer shows "Meta (kg)".
- US4 "The goal on the Peso card" (REQ-34 to REQ-36, 42, 53 there): the goal mark, the "Meta 70 kg · faltan ..." line and the assistant's reached-by-direction rule. Until then the Peso card keeps today's ring and the assistant keeps its current reached rule.

## User stories

### US1 (P1): "Meta de peso" in Configuración
As the user, I want to set my goal and its direction in settings so that the dial and the assistant know whether I want to gain or lose.

- **REQ-1:** The profile (`/perfil`) has a "Meta de peso" group inside "Medidas corporales" with a two-option choice "Disminuir" / "Aumentar" under the group label "Objetivo", a number field "Meta de peso" (30–150 kg, step 0.1) and the action "Quitar meta". W is the field "Peso actual" above it, empty when there is none. With no goal the choice and field are empty; with a goal they show it. "Guardar" is the page's.
  - Given W = 74.5 and no goal, then "Peso actual" reads 74.5 and the goal and choice are empty. Given no weight, then "Peso actual" is empty. Given the group, then the "Disminuir" / "Aumentar" choice is a group named "Objetivo" (read by a screen reader with the group).
- **REQ-2:** Saving a changed goal needs both fields; it sets the active goal and the direction, and writes or replaces the current month's history row (one row per user and month), all together or not at all. The current month is the browser's local month, and the server does not substitute its own. On success the toast is the profile's, "Perfil guardado". A missing choice is refused with "Elige si quieres aumentar o disminuir de peso."; a missing number with "Escribe tu meta en kilogramos."; nothing changes (where they show: REQ-11). With both empty there is no goal, which is not a refusal.
  - Given no goal and no weight logged, when I save Disminuir and 70 in November 2026, then the active goal is 70, one row (Nov 2026, 70, Disminuir) exists and "Perfil guardado" shows. Given I save Aumentar and 80 the same month, then still one row, now (80, Aumentar).
- **REQ-3:** Validation, in the form and on the server: goal 30–150 in 0.1 steps; with a weight on screen (the one being saved, `profile` REQ-10), Aumentar needs G > W and Disminuir needs G < W; refused with the message below, nothing changes. A value with more than one decimal is rejected, not rounded.
  - Given W = 74.5: Disminuir 74.4 saves; Disminuir 74.5 and 74.6 are refused with "Para disminuir, tu meta debe ser menor que tu peso actual (74.5 kg)."; Aumentar 74.6 saves; Aumentar 74.5 is refused with "Para aumentar, tu meta debe ser mayor que tu peso actual (74.5 kg)."; 29.9 and 150.1 are refused with "La meta debe estar entre 30 y 150 kg."; 70.55 is refused with "Usa un solo decimal, por ejemplo 70.5.". Given no logged weight, then Aumentar 40, Aumentar 30 and Disminuir 150 save.
  - Given a direct request with goal 20 or 70.55, then it is rejected and the goal and history are unchanged.
  - Given a stored weight of 74.45, then W reads 74.5 (rounded half up to tenths, NFR Precision); Disminuir 74.5 is refused with "Para disminuir, tu meta debe ser menor que tu peso actual (74.5 kg)." and Disminuir 74.4 saves.
- **REQ-4:** A goal lasts until replaced or cleared. In a later month the section shows the goal and direction with the note "heredada de <mes>" (the month of the latest row), plus " de <año>" when that year is not the current one; no row is created until I save. An inherited goal already passed stays active and valid until I edit it; the new values are then validated by REQ-3.
  - Given a row (Oct 2026, 70, Disminuir), W = 68 and today is 1 December 2026, then the section shows 70, Disminuir and "heredada de octubre", no December row exists, and the goal is active. Given I save 66 in December, then a December row (66, Disminuir) exists and the note is gone.
  - Given a row (Oct 2025, 70, Disminuir) and today is 15 November 2026, then the note reads "heredada de octubre de 2025".
- **REQ-5:** "Quitar meta" empties the fields as an unsaved change; saving clears the active goal, keeps all history rows and writes none. There is no confirmation, and the action is disabled when there is no goal. The direction applies only while there is an active goal: after removal the dial, the Peso line and the assistant treat the user as having no goal, even though the latest history row still exists.
  - Given goal 70 (Disminuir) set in November, when I remove it and save, then the active goal is empty, the November row still holds (70, Disminuir), and the assistant says "No has fijado meta de peso."; once US3 and US4 of `metric-dials` ship, with W = 80 the dial limits are 75–85 (the no-goal rule) and the Peso line reads "Sin meta". Given I then save Aumentar 85 in November, then that row becomes (85, Aumentar).
- **REQ-6:** The migration creates the history table and, for a user with a goal, adds one row for the month the migration runs (November 2026 if it is applied in November 2026): Disminuir when G < the latest logged weight, else Aumentar (equal, or no weight, gives Aumentar). The latest logged weight is the weight on the most recent date that has one. Users without a goal get no row. Nothing is dropped and `users.weight_goal_kg` stays. It runs only with the user's explicit yes, and it is delivered together with the code of this feature.
  - Given G = 70 and latest weight 74.5, then (Nov 2026, 70, Disminuir). Given G = 80 and latest 74.5, or no weight, then Aumentar. Given weights 72.0 on Nov 3 and an empty weight on Nov 10 (day logged, no weight), then the latest logged weight is 72.0.
- **REQ-7:** Every goal set or removal updates `users.weight_goal_kg`, which is still what the dashboard and the assistant read as the goal. The direction is read from the latest history row (greatest month, REQ-12) while there is an active goal and that row's goal equals the active goal; otherwise (no row, or a row whose goal differs) it is inferred as in REQ-6. With no goal there is no direction. Interim: the modal no longer shows "Meta (kg)".
  - Given I save 70 in the profile, then the dashboard and the assistant's "¿Cuál es mi meta?" use 70.
  - Given a goal of 70 set in the database with no history row and W = 74.5, then the direction is Disminuir; given a goal of 80, or 74.5, then Aumentar; given no weight, then Aumentar. Given a row (Nov, 70, Disminuir), an active goal of 80 set in the database and W = 74.5, then the direction is Aumentar.
  - Given goal 70 with no history row, W = 74.5 (Disminuir) and later W = 69, then the direction reads Aumentar (the inferred direction flips once the goal is passed; accepted).
- **REQ-8:** The assistant's "Fijar mi meta" opens the profile at "Meta de peso"; "Registrar mi peso" opens the dashboard.
  - Given "¿Cuál es mi meta?" with no goal, when I choose "Fijar mi meta", then `/perfil` opens with "Meta de peso" in view. Given "Registrar mi peso", then the dashboard opens.
- **REQ-9:** A failed goal save changes nothing: the active goal and the history row are untouched, the form keeps the direction and number I typed, the toast "No se pudo guardar tu perfil" shows, and the failure is logged with context (NFR Privacy).
  - Given I typed Disminuir and 70 and the save request fails, then the goal and history are as before, the fields still read Disminuir and 70, and the toast shows.
- **REQ-10:** A failed goal removal changes nothing: the goal and history are untouched, the removal stays as an unsaved change that can be saved again, the toast "No se pudo guardar tu perfil" shows, and the failure is logged with context (NFR Privacy).
  - Given goal 70, "Quitar meta" and a save that fails, then the goal is still 70, the page reads "1 cambio sin guardar", and the toast shows.
- **REQ-11:** Feedback in "Meta de peso": refusals (REQ-2, REQ-3) show inline under the field they concern when I press "Guardar", and focus moves to the first refused field of the page; saved and failed results (REQ-2, 5, 9, 10) are toasts, announced politely to screen readers when they appear (observable: a live region with role="status" or aria-live="polite" holds the toast text); one save runs at a time (`profile` REQ-14). "Quitar meta" keeps focus.
  - Given a goal of 70 and no choice, when I press "Guardar", then "Elige si quieres aumentar o disminuir de peso." shows under the choice and focus is on it. Given a choice and no goal, then "Escribe tu meta en kilogramos." shows under the goal and focus is on it. Given W = 74.5, Disminuir and 74.6, then the refusal shows under the goal and focus is on that field. Given a successful save, then "Perfil guardado" is announced without moving focus.
- **REQ-12:** History ownership and key: every history row belongs to the signed-in user, taken from the session only; no request carries a user id, and reads and writes of the goal, the history and the weights used for validation never touch another user's data. A month is a calendar year and month, not a timestamp; there is at most one row per user and month; "the latest row" is the one with the greatest (year, month), not the last inserted. The app never deletes history rows, and they are not part of the Papelera.
  - Given users A and B, when A saves a goal, then B's goal and rows are unchanged and A's validation uses only A's weights. Given the Nov 2026 row was inserted first and the Oct 2026 row after it, then the latest row is Nov 2026. Given "Quitar meta" or a later save, then no row is deleted.
- **REQ-13:** Server write rules: a goal is accepted only together with a direction and the month it applies to; a goal without a direction is rejected. Removal is the same action with an empty goal and writes no history row. An out-of-date page (cached, or an old modal) that sends a goal without a direction, or a goal outside 30–150 or with more than one decimal, gets a visible error (the failure toast of that action) and nothing changes. A month that is not a valid calendar year and month is rejected the same way. Goal limits apply from this feature; weight limits start with US3 of `metric-dials`.
  - Given a request with a goal and no direction, then it is rejected and nothing changes. Given an old modal sending weight 20 after this feature, then it is still accepted (weight limits start with US3).

## Edge cases and errors

- Failed save or removal: REQ-9, REQ-10. Refusals: REQ-2, REQ-3, REQ-11. First of a month: no new row (REQ-4). Goal with no history row: REQ-7.
- Two browser tabs or two overlapping goal saves: the last write wins and leaves one row for the month with an active goal from the same save, never mixed; the other tab catches up on its next refresh without an error (REQ-2, which owns the all-or-nothing write).
- The seed copies a goal unchanged even when it lies outside 30–150 or has two decimals; the section shows it and saving applies REQ-3. Re-running the migration never overwrites or duplicates a row. The migration only adds, so undoing it loses no existing data (REQ-6).
- Every existing reader of the active goal keeps its old value and meaning (REQ-7); the plan lists them.
- A device with a wrong clock: the browser's date is trusted. An out-of-date page: REQ-13. History rows are never deleted: REQ-12.

## Non-functional requirements

- Accessibility: the section is keyboard operable with a visible focus; the choice is a named group (REQ-1); results announced politely (REQ-11).
- Precision: stored weights are rounded to tenths, half up, before every comparison with a goal (REQ-3 validation, REQ-6 seed, REQ-7 inference); "Tu peso actual" and the refusal text show one decimal.
- Format: kg use a period everywhere ("71.5 kg").
- Privacy: failure logs carry the operation and the error, never a weight or goal value; nothing is sent outside the app.
- Errors are never swallowed (constitution 6). Breakpoints 937/938 only (CLAUDE.md).

## Assumptions

- The "Meta de peso" form follows the existing pattern of Configuración's other sections.
- The group label "Objetivo" over the Aumentar / Disminuir choice (REQ-1) is proposed wording, to be confirmed at approval.
- The assistant amendment of `specs/assistant-data-scope/spec.md` (v1.9.2, the "Fijar mi meta" link) takes effect with this feature; its reached-rule part waits for US4 of `metric-dials`.

## Open questions

- None.

## Progress

- [ ] US1 (P1): Meta de peso, migration, assistant link (REQ-1 to REQ-13)

## Change log

| Version | Date | Change |
|---|---|---|
| 1.0 | 2026-11-23 | Initial spec, split from `specs/metric-dials/spec.md` US2 (old REQ-11 to 18, 37, 38, 46 to 48 renumbered REQ-1 to 13; map in decisions.md) |
| 2.0 | 2026-12-15 | MAJOR, authorized by the user at the `profile` Gates 1 and 2: the goal moves from Configuración to `/perfil` and is saved with the rest of the profile (REQ-1, 2, 3, 5, 8 to 11, 13); `PUT /api/goals` is removed. History, limits and direction rules are unchanged |

## Approvals

Needed at the plan gate (Always ask):

- Database migration creating the `weight_goal_months` table and seeding November 2026, applied with `npm run db:migrate` (runs only with the user's explicit yes at that moment).
- Schema change in `src/lib/validation/schemas.ts`: the goal range goes from 20–400 to 30–150.
- No new dependencies.
