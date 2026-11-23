# Decisions: Metric dials, goal

**Spec:** [spec.md](spec.md)

> Full lane only. Lite features keep their decisions inside `feature.md`.

One line per grilling decision: `<decision>: <reason>`. The spec doesn't repeat them.

## Decisions

- D1 `metric-dials` is split into 3 Full features; this is the first (US2 only). US1 is built, so `specs/metric-dials/spec.md` is now `partial`; US3 and US4 become later features (user, 2026-11-23): the original was too large for one spec and the goal must ship before the modal is removed.
- D2 Goal range is 30–150 kg in 0.1 steps; the current server schema (`src/lib/validation/schemas.ts:78-81`, 20–400) is tightened (user, 2026-11-23): the dial and the form must agree on one range. Weight limits stay 20–400 until US3.
- D3 The goal UI is a new Configuración section "Meta de peso" (user, 2026-11-23): today the only goal input is "Meta (kg)" inside WeightDialog (`DataColumn.tsx:170-203`) and the modal goes away in US3; a typed field fits a value set rarely.
- D4 After this feature the modal stops showing "Meta (kg)" and holds only "Peso de hoy (kg)": there is always one way to set the goal and one to log the weight.
- D5 Direction must agree with the latest weight, and an inherited goal already passed stays valid until edited: a goal lasts until reached or replaced, and nothing may change it on its own.
- D6 `users.weight_goal_kg` stays the active goal (user); a history table holds one row per user and month with goal and direction; same-month save replaces the row; no rows at month start; only the current month is editable; the migration seeds November 2026. "Month" is only the history key (the user: "But for now keep as is"); later months show the goal as inherited.
- D7 The assistant keeps reading the active goal; "Fijar mi meta" opens Configuración, "Registrar mi peso" opens the dashboard: the removed modal's goal field needs a new entry point.
- D8 The history table is a conscious exception to soft delete: rows are never deleted and are not in the Papelera, because they are a log, not user content to restore. It still keeps `seq` autoincrement with `ORDER BY seq` on reads, the UTC session and no json columns (CLAUDE.md storage invariants). "Latest" is by (year, month), never by `seq`.
- D9 `npm run db:import -- --replace` truncates the history table (accepted risk): directions fall back to inference (REQ-7) and re-saving the goal rebuilds the row.
- D10 The REQ-6 seed runs against the real database only through the approved migration, never by script or hand: Always ask item 4.
- D11 A goal with no history row gets its direction inferred as the seed does, so an existing goal always has one; the flip once the user passes it (goal 70 at 69 kg reads Aumentar) is accepted: it only affects goals written straight into the database.
- D12 The browser's local date decides "this month"; the server does not substitute its own and a wrong-clock device is trusted: the whole app is browser-date based and a guard would be a second source of truth.
- D13 The inherited note adds the year when it is not the current year: two Octobers are never confused.
- D14 A value such as 70.55 is rejected, not rounded: changing a number silently is worse than a message.
- D15 "Quitar meta" has no confirmation, is disabled with no goal and creates no history row.
- D16 Refusals show inline under the field with focus moved to it; saved, removed and failed results stay toasts: the user sees which field to fix.
- D17 Stored weights are rounded to tenths, half up, before every comparison with a goal: validation, seed and inference see the same number.
- D18 Approved Spanish (Mexico) wording is quoted exactly in the requirements: refusals and range (REQ-3), missing fields and "Meta guardada" (REQ-2), "Meta quitada" (REQ-5), "No se pudo guardar tu meta" and "No se pudo quitar tu meta" (REQ-9, REQ-10), "Aún no registras tu peso." (REQ-1). The group label "Objetivo" is proposed, to be confirmed at approval.
- D19 The migration and its code land together: there is no delivered state with the Meta de peso code and no history table; saving writes the active goal and the history row together or not at all.

### Drift facts (2026-11-23)

- No `weight_goal_months` table or migration exists; the newest migration is `20261018120000_daily_log_report`. The folder name `20261115120000` in the old plan was a placeholder: the real name is set when the migration is created.

### Requirement map (old `metric-dials` id to new)

REQ-11 to 1, REQ-12 to 2, REQ-13 to 3, REQ-14 to 4, REQ-15 to 5, REQ-16 to 6, REQ-17 to 7, REQ-18 to 8, REQ-37 to 9, REQ-38 to 10, REQ-46 to 11, REQ-47 to 12, REQ-48 to 13.

Wording changes from the source: references to old D-numbers and REQs were repointed (REQ-5, REQ-7, REQ-13 examples that depend on US3/US4 say so); REQ-7's last example drops the Peso line and reached rule, which are US4.

## Constraints for the planner

"How" details moved out of the spec (formulas, schemas, components, libraries). Starting point: `specs/metric-dials/plan.md` "Data model and migration", "Interfaces", "Direction and reached rule" (the US2 parts) and `specs/metric-dials/checklists/data.md`.

- Table `weight_goal_months` (one row per user and month), with `seq` autoincrement, `ORDER BY seq` on reads, UTC session, no json columns, no `deleted_at`, unique per (user, year, month), month 1–12 and direction values constrained.
- Seed inside the migration is idempotent (`ON CONFLICT DO NOTHING`) and includes soft-deleted users by the same rule; goals outside 30–150 are copied unchanged.
- Goal write is one transaction (active goal and month row); removal touches only the active goal; the route rejects a non-calendar month and a goal without a direction.
- Weights are compared in integer tenths, half up. Direction helper: latest row (by year, month) if its goal equals the active goal, else inferred.
- Failure logs: operation name and error only, never the typed or stored value.
- List every reader of `users.weight_goal_kg` and keep its behavior (dashboard, DataColumn, metrics, assistant, test helpers).
- Never `prisma migrate reset`; fallback is `migrate deploy`; `db:generate` rewrites the client under the running :3000 server (warn the user).

## Pre-approved

Items from the tasks' Approvals section that the user approved at the plan gate (date).

- Full e2e (T017): 28 failures, all in theme-palette.spec.ts and theme-switch.spec.ts (dark theme). Not caused by this feature: e.g. theme-switch:93 looks for "Editar horarios", which exists neither on main nor on this branch. 504 passed.

## Accepted with known issues

Recorded when a loop hits its cap and the user accepts.

- Full e2e (T017): 28 failures, all in theme-palette.spec.ts and theme-switch.spec.ts (dark theme). Not caused by this feature: e.g. theme-switch:93 looks for "Editar horarios", which exists neither on main nor on this branch. 504 passed.
