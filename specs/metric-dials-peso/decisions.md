# Decisions: Metric dials, Peso

**Spec:** [spec.md](spec.md)

> Full lane only. Lite features keep their decisions inside `feature.md`.

One line per grilling decision: `<decision>: <reason>`. The spec doesn't repeat them. D2 to D12 are carried from `specs/metric-dials/spec.md` (confirmed there by the user, 2026-11-15); the original id is in brackets.

## Decisions

- D1 One feature with US3 then US4 of `metric-dials`, and the REQs unchanged (user, 2026-11-23): the source has 50 REQs and the Full limit is 30; US4 (goal on the card) needs the Peso dial from US3.
- D2 [D6] Peso edits today's weight (one record per day) and always shows the latest logged weight whatever the tab; before the first weight: "—", needle at 50: a week without a weigh-in would show "—" and invite a wrong save, and 50 must never look like a logged weight.
- D3 [D7, D8] Limits are absolute 30–150 with 5 kg windows around W and G, recomputed only after a save: 0.1 kg over 30–150 is 1,200 notches on a 270° sweep (a move over 5 kg takes two turns, accepted). Drag plus small − / + buttons (hold to repeat; on phones only the knob captures the finger): 0.1 kg is about 1px of finger travel and phones have no arrow keys or wheel.
- D4 [D9, D18g/j/k/l, D20d/m/l] Save once when the dial settles or 600 ms after the last key, wheel or step; flush on leaving; toast "Deshacer" 8 s, timer pauses on hover or focus, no retry after a failed Deshacer; hold-to-repeat 400 ms then 100 ms; touch areas 44×44px: one save per gesture, no data lost, keyboard users need more than 8 s, one clear state after a failure.
- D5 [D3, D10] No double-click reset on Peso (it would save a weight by accident). The line under the dial replaces the ring's % progress.
- D6 [D11] A stored weight outside 30–150: needle at the nearest end, readout shows the real number.
- D7 [D13, D18i] New weights are limited to 30–150 in 0.1 steps on the server (today 20–400); 70.55 is rejected, not rounded: changing a number silently is worse than a message.
- D8 [D18a/c, D20b] The 5 kg window applies only when the normal rule gives less than 5 kg (25 kg with Aumentar 70 keeps its goal in view); no goal mark when G lies outside the visible scale (a pinned mark would read as "goal at the end").
- D9 [D18f, D20f] A "Deshacer" restore is its own operation, exempt from the 30–150 limit and the one-decimal check, bounded by the old 20–400: it must restore exactly, but not accept anything.
- D10 [D17, D20a, D20i] The assistant's "meta alcanzada" follows the direction rule (at or below G for Disminuir, at or above for Aumentar), as the card does; stored weights are rounded to tenths half up first; the line drops a trailing ".0" and the readout keeps one decimal: counted from the first weight ever the assistant says "¡Ya alcanzaste tu meta!" while the card says "faltan 10 kg"; "0 kg to go" beside "not reached" contradicts itself. The sentence "Te faltan 0 kg" is removed. The spec-writer suggested a later change; the user chose now.
- D11 [D18e, D20e] The browser's local date decides "today"; a wrong-clock device is trusted: the whole app is browser-date based.
- D12 [D18m/q, D19] "Meta 70 kg" with no "faltan" when there is a goal and no weight; kg use a period; approved wording quoted in the REQs ("Bajar 0.1 kg", "Subir 0.1 kg", "No se pudo guardar tu peso. Intenta de nuevo.", "No se pudo deshacer. Intenta de nuevo.").
- D13 [D18r/s] The dial stays usable while a save is in flight (latest value wins); with two tabs the last write wins.
- D14 [D16 part] The modal and the old ring gauge (`WeightDialog`, `RadialGauge`) are removed once nothing uses them (REQ-1).
- D15 The assistant's reached rule ships in US2 together with the card line, so card and assistant never disagree. This feature owns the amendment of `specs/assistant-data-scope/spec.md` REQ-19 (the old rule is still there; the earlier amendment lived only in the unbuilt `metric-dials`); the edit of that file is a planned task of US2.
- D16 (user, 2026-11-23) Add a nullable column on `daily_logs` that stores the weight a save replaced: the restore route (REQ-11, REQ-14) verifies on the server that it only restores what today's record held before; REQ-14 keeps its behavior and the "only back to what the record held" rule. Replaces the earlier "no migration" premise; the plan names the column and the migration still needs `npm run db:migrate` approval at its time.
- D17 (user, 2026-11-23) Hard delete of today's `daily_logs` row on Deshacer is an explicit exception to the soft-delete rule, only when the undone save created the row and it holds nothing else: the table has no `deleted_at` and is not in the Papelera, and a leftover empty row would change Adherencia, Calorías and Proteína (REQ-11). The restore runs in one transaction.
- D18 (user, 2026-11-23) Two-tab rule for "Deshacer" (REQ-18): with the replaced-weight column (D16) the server rejects a restore when today's weight is no longer the one that save wrote; the tab shows "No se pudo deshacer. Intenta de nuevo." and catches up to the newer weight: an undo must never overwrite newer data. Saves stay last-write-wins.
- D19 (user, 2026-11-23) On wide screens the − and + buttons sit one on each side of the dial (− left, + right) and the dial stays centered; focus order follows: tabs, −, knob, +. The compact placement is left to the plan (44×44px, − before +).

### Requirement map (old `metric-dials` id to new)

US1: REQ-19 to 1, 20 to 2, 21 to 3, 22 to 4, 23 to 5, 24 to 6, 25 to 7, 26 to 8, 27 to 9, 28 to 10, 29 to 11, 30 to 12, 31 to 13, 32 to 14, 33 to 15, 39 to 16, 40 to 17, 41 to 18, 49 to 19, 50 to 20, 51 to 21, 52 to 22.
US2: REQ-34 to 23, 35 to 24, 36 to 25, 42 to 26, 53 to 27.

Old REQ-48 (server write rules, out-of-date pages) has no new id: the goal part shipped as `metric-dials-goal` REQ-13; the weight part is REQ-14, the edge-case line and REQ-12.

### Wording changes from the source

REQ text and examples are verbatim except: cross-references repointed (old D-numbers to D1 to D15 above; REQs of other stories to `metric-dials` or `metric-dials-goal` ids, US4 now US2); REQ-18 drops the goal-save sentence (owned by `metric-dials-goal`); REQ-19 and REQ-21 point at `metric-dials` REQ-2 and REQ-43 (shipped).

### Context changes from shipped US1 and US2 (premises only, no REQ behavior changed)

- Overview: the modal edits the goal no more (`metric-dials-goal` removed "Meta (kg)"; it still holds "Peso de hoy (kg)" and its title "Peso y meta"); the goal history, direction and "Meta de peso" exist; the Peso tile is still the old ring (`GaugeTile` with `RadialGauge`, % from `weight.ratio`).
- Overview and Approvals: no dependency (`motion` is already in); the migration premise was dropped in 1.1 (D16); the source's delivery notes on story order, migration and the goal's new home are dropped.
- Non-goals: the goal form and history are done, not part of this feature.
- Source Always ask (dependency, migration) becomes Approvals: no dependency; migration and hard-delete exception added in 1.1 (D16, D17); plus the API contract and the assistant amendment.
- Source "freeze lifted for this feature only" (D16) and the Android/e2e remarks for US1/US2 are not carried: the e2e freeze is a project state, not a requirement; Test expectations still require rewriting the tests this breaks.

## Constraints for the planner

"How" details moved out of the spec. Starting point: `specs/metric-dials/plan.md` (US3 and US4 parts) and the checklists in `specs/metric-dials/checklists/`.

- Reuse `src/lib/weight-goal.ts` (`toTenths`, `formatKg`, `latestWeight`, `goalDirection`): tenths, half up, one direction rule for card, form and assistant.
- `src/components/nutrio/DetentDial.tsx` already has a read-only state and a settle event only partly; Peso needs the editable mode, the goal mark and the − / + controls; the three read-only dials stay unchanged.
- The Peso tile uses `GaugeTile` and `weight.ratio` in `metrics.ts`; the ratio and the % progress are removed with REQ-25.
- The assistant's reached rule lives in `src/lib/domain/chat-metrics.ts` (progress `ratio >= 1` today).
- Weight schema: 30–150 in 0.1 steps in `src/lib/validation/schemas.ts`; the restore operation is separate (REQ-14).
- The plan records the numeric rules left open (legible end labels already shipped; fit rule with − / +) and the scroll/touch handling.

## Pre-approved

Items from the tasks' Approvals section that the user approved at the plan gate (date).

- D16: the user's yes (2026-11-23) for the migration (nullable replaced-weight column on `daily_logs`); applied only at the plan's STOP task, never before.
- D17: the user's yes (2026-11-23) for the hard-delete exception on Deshacer.

## Accepted with known issues

Recorded when a loop hits its cap and the user accepts.

- T001 baseline (2026-11-23, before any US1 UI change): 41 failed, 31 did not run, 149 passed. Failures: 35 in theme-palette.spec.ts (dark theme, REQ-6 to REQ-9), 5 in assistant-a11y.spec.ts (REQ-14, REQ-22, REQ-35), 1 in dashboard.spec.ts:23 (top bar). Titles saved in `.sdd/reports/metric-dials-peso/baseline-t001-failures.txt` (local, gitignored). US1 must add none beyond these.
- T030 full suite (2026-12-13, commit c6fe889): 612 passed, 56 failed, 37 did not run. 38 failures match the T001 titles. The other 18 (a-theme-visual 10, assistant-look 4, theme-switch 2, assistant-noscope 1, assistant-parity 1) were run against `main` (ab0755f): all fail there too, except `a-theme-visual` home, which passes on `main` only within the pixel threshold of a stale local screenshot (19 Nov) and fails here by the intended Peso card change. Not fixed in this feature.
