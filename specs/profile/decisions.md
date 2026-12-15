# Decisions: Profile

**Spec:** [spec.md](spec.md)

> Full lane only. Lite features keep their decisions inside `feature.md`.

One line per grilling decision: `<decision>: <reason>`. The spec doesn't repeat them.

Request (user, 2026-12-15): "Create a profile page that looks like the attached image. Generate some mockups that fits better with the project. Make it interactive and dynamic." Then, on the mockups: "Go ahead with A and C". Then, on the nine grilling questions: "yes to all, write the spec".

## Decisions

Confirmed by the user in grilling (2026-12-15):

- D1 One page (A) with C as its "Medirme" mode, on desktop and phone: one set of data and one save.
- D2 Measurements keep one dated record per day, shown only as the latest value and the change since the previous one: past values cannot be recovered if they are not stored now.
- D3 Weight and goal are the existing ones, and the goal form moves here from Configuración: one place to edit each thing.
- D4 Login no longer overwrites name and email: a profile edit would be lost at the next sign-in. This touches auth.
- D5 No photo upload: it adds file storage, size limits and deletion; it can be a later feature.
- D6 One all-or-nothing save with "Descartar" and a leave warning, and no undo after saving.
- D7 Birth date, height, exercise days and notes are kept, and all but exercise days can be empty (it has a stored default of 4).
- D8 The assistant does not read the new data, and Privacidad lists it.
- D9 Delivery in three parts, page first and tape last: the page is useful after the first, and the experimental pieces come last.

Made while writing the spec, confirmed by the user at Gate 1 (2026-12-15):

- D10 The goal is checked only when it or its direction changes: the mockup checked it always, which would block saving the weight on the day the goal is reached.
- D11 Out-of-range or off-step values are refused, not adjusted (the mockup adjusted them): same rule as the goal (`metric-dials-goal` D14), changing a number silently is worse than a message.
- D12 Saving an unchanged weight or measurement records nothing: the page cannot tell "measured again, same value" from "not measured".
- D13 A saved weight or measurement can be replaced but not emptied: emptying is ambiguous between "delete today's" and "delete all". Deleting measurement history is not offered.
- D14 "Descartar" keeps a short "Deshacer" (D6 drops it only after saving): it protects long notes from one wrong tap and needs no server.
- D15 The figure ignores weight: a circumference says where it changes, weight does not.
- D16 (US1 check, 2026-12-15) Left as they are: the server takes the date the browser sends (Terms: the browser's day decides), so a direct request could date the user's own data ahead; "Salir sin guardar" after back does nothing in a tab with nothing before the profile; the logged error is the raw one, as in the other routes, after zod and `validateProfile` have run; the "first sign-in creates the account" branch was checked by hand on a throwaway database, because e2e always starts with a user.
- D17 (final check, 2026-12-15) Left as they are: from an empty value, the first arrow on the tape or the ruler gives the start value plus one step (+ gives the start value); no test covers a cancelled touch or a value typed while the tape coasts; the tape's ink colours are literals, as its yellow band is the same in both themes. None blocks a requirement.

## Constraints for the plan

"How" details moved out of the spec (formulas, schemas, components, libraries).

- The migration only adds: the picture on the user, a separate private table for birth date, height and notes (see plan, "Private by construction"), and a table of measurements with one row per user and day and nullable values. It follows the storage rules (`seq` autoincrement and `ORDER BY seq`, UTC session, no jsonb). Dates are calendar dates, like `daily_logs.date`.
- Measurement rows are a log, not user content: no `deleted_at` and not in the Papelera, the same exception as `metric-dials-goal` D8.
- `toUser` feeds the session, `/api/auth/me` and the dashboard layout: the new private fields must not travel through it (REQ-16). The picture may.
- The save is one transaction over user, goal, month row, today's weight and measurements. The weight part keeps `replaced_weight_kg` as `/api/daily-logs/[date]` writes it, or the dashboard's Deshacer breaks.
- Goal rules come from `src/lib/weight-goal.ts`, not a copy. Reuse the dashboard's dial code where it fits.
- Remove what the move leaves without use (`WeightGoalForm`, its CSS, the settings page's goal reads). `tests/e2e/weight-goal.spec.ts`, `metric-dials-peso.spec.ts`, `assistant-progress.spec.ts`, `assistant-a11y.spec.ts` and `tests/unit/chat-metrics.test.ts` assert the old place.
- Drawing code for the figure, dial, ruler and tape exists in `docs/mockups/perfil.html`. No new dependency is expected.
- `npm run db:import -- --replace` truncates the tables (`scripts/import-db-json.ts:83`), so it would also erase the profile data, which `data/db.json` does not have: the plan says so, as `metric-dials-goal` D9 did.

## Pre-approved

Items from the tasks' Approvals section that the user approved at the plan gate (2026-12-15).

- The migration on the real database (T003), with a backup in `data/backups/` first.
- The login change (T009).
- Removing the `PUT /api/goals` route (T016).
- Amending `metric-dials-goal`, `metric-dials-peso` and `assistant-data-scope` (T017).

## Accepted with known issues

Recorded when a loop hits its cap and the user accepts.

- none
