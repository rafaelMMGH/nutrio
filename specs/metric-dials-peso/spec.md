# Spec: Metric dials, Peso

**Lane:** full
**Status:** implemented (2026-12-13; Gate 1 and Gate 2 approved 2026-11-23; spec v1.3)
**Version:** 1.3 · **Branch:** feature/metric-dials-peso · **Owner:** Rafael Martinez

> Budget: ~150 lines. Third of three features split from `specs/metric-dials/spec.md` (US3 and US4 there; US1 and US2 are built, the latter as `metric-dials-goal`). UI copy is quoted in Spanish (Mexico). W = the latest saved weight, G = the active goal. "The modal" is today's weight dialog. `metric-dials` REQ-n means a requirement of that spec; old-to-new ids are in decisions.md.

## Overview

The three other metric cards are already read-only dials and the goal already lives in Configuración with a direction and a per-month history, but the Peso card is still the old ring: weight is typed into a modal and the ring shows a % progress. This feature makes Peso a dial: today's weight is edited by turning it (0.1 kg steps) with limits that fit the situation, one save per gesture and "Deshacer", and the modal goes away (US1). Then the Peso card shows the goal as a mark and a line under the dial, and the assistant counts the goal as reached by the same direction rule (US2). No new table or dependency is needed; one nullable column on the daily record lets the server check "Deshacer" (Approvals).

## Goals / Non-goals

- Goal: today's weight is edited on the Peso dial, with limits that fit the situation, one save per gesture and "Deshacer" (US1).
- Goal: the Peso card shows the goal as a mark and a line under the dial, and the assistant agrees with it on whether the goal is reached (US2).
- Non-goal: recording real intake, or changing the other three dials, Adherencia's formula, the KPI row or "Comidas de hoy".
- Non-goal: showing past months' goals, or changing the goal form in Configuración (shipped in `metric-dials-goal`).
- Non-goal: fixing the older e2e debt.

## User stories

### US1 (P1): Edit Peso on the dial
As the user, I want to turn the Peso dial to log today's weight so that I do not need a form.

- **REQ-1:** The Peso tile no longer opens a dialog. The modal and the old ring gauge are deleted once nothing uses them.
  - Given I click or press the Peso tile, then no dialog opens.
- **REQ-2:** Peso shows the latest logged weight whatever the tab, as "N.N kg".
  - Given logs 72.0 (Nov 10) and none this week, when tab Semana is selected, then "72.0"; switching tabs never changes it.
- **REQ-3:** Before the first weight, the readout is "—" and the needle rests at 50, moved inside the REQ-4 limits when 50 falls outside; the first turn starts from there.
  - Given no weight and no goal, then "—" with the needle at 50. Given no weight, Disminuir 70, then the needle rests at 65; given Aumentar 40, at 45.
- **REQ-4:** Limits are computed in three steps: the row below; then clamped to 30–150; then, only if the result is narrower than 5 kg, widened to 5 kg at the nearest end (30–35 or 145–150, D8). The direction rows apply only while there is an active goal (`metric-dials-goal` REQ-5, REQ-7):
  | Situation | Minimum | Maximum |
  |---|---|---|
  | No W, no G | 30 | 150 |
  | No W, Aumentar | 30 | G + 5 |
  | No W, Disminuir | G − 5 | 150 |
  | W, no G | W − 5 | W + 5 |
  | W, Aumentar | W − 5 | max(G, W) + 5 |
  | W, Disminuir | min(G, W) − 5 | W + 5 |
  - Given no W, no G: 30–150. No W, Aumentar 70: 30–75; Aumentar 148: 30–150. No W, Disminuir 70: 65–150; Disminuir 32: 30–150.
  - Given W = 74.5, no G: 69.5–79.5; W = 32: 30–37; W = 148: 143–150; W = 30: 30–35 (exactly 5 kg, not widened).
  - Given W = 74.5, Aumentar 80: 69.5–85. Aumentar 80, W = 82 (passed the goal): 77–87.
  - Given Disminuir 70: W = 80: 65–85; W = 68 (passed): 63–73; W = 33, Disminuir 32: 30–38.
  - Given a narrow result: W = 25, no G: 30–35. W = 27, no G: 22–32 clamps to 30–32, so 30–35. W = 25, Aumentar 70: 30–75. W = 155: 145–150. W = 160: 145–150.
- **REQ-5:** Limits are recomputed only after a save, never during a turn.
  - Given W = 80, Disminuir 70 (65–85), when I drag to 68 and release, then the range stays 65–85 during the drag and becomes 63–73 after the save. Reaching 60 from 80 takes two turns (65 first, then 60–70).
- **REQ-6:** A stored weight outside 30–150: the needle rests at the nearest end and the readout shows the real number.
  - Given W = 28.0, then "28.0 kg", limits 30–35 and the needle at 30. Given W = 25.0, then limits 30–35 and the needle at 30; with Aumentar 70, limits 30–75 and the needle at 30. Given W = 160.5, then "160.5 kg", limits 145–150 and the needle at 150.
- **REQ-7:** The step is 0.1 kg. Drag, ArrowUp/Down (0.1), Home/End (to the limits) and the wheel while the knob is focused work as in the stock dial. PageUp/PageDown move one tenth of the visible scale, rounded to the step and never less than one step. PageUp, PageDown, Home and End are clamped to the limits. Double-click does not reset or save.
  - Given 71.0 focused, when I press ArrowUp 5 times, then 71.5. Given limits 66–76 (a scale of 10 kg) and 71.0, when I press PageUp, then 72.0; PageDown from 71.0 gives 70.0. Given limits 30–35 and 31.0, when I press PageUp, then 31.5 (a tenth of 5 kg is 0.5; the "never less than one step" rule is a guard, since REQ-4 makes every scale at least 5 kg wide). Given limits 66–76: 75.5 and PageUp gives 76.0; 66.4 and PageDown gives 66.0; Home gives 66.0; End gives 76.0. Given I double-click the knob, then the value and records are unchanged and nothing is saved.
- **REQ-8:** Small − / + buttons on the Peso card, named "Bajar 0.1 kg" and "Subir 0.1 kg", move 0.1 kg per press. Held, the first repeat comes 400 ms after the press and then one every 100 ms. On phones (compact layout) each has a touch area of at least 44×44px. They are disabled (`aria-disabled`) at the limits, and keyboard focus is not lost when that happens while one is focused or held (REQ-20).
  - Given 71.0 and limits 66–76, when I press + once, then 71.1. Given I hold + for 1,050 ms and release, then 8 steps happened (the press, then repeats at 400, 500, 600, 700, 800, 900 and 1,000 ms) and the value is 71.8. Given I keep holding, then it stops at 76.0 with + disabled and keyboard focus is not lost.
- **REQ-9:** One save per gesture: when the dial settles after a drag or a flick (never while it coasts), or 600 ms after the last key, wheel or − / + step. A pending save (inside the 600 ms pause, or while the needle coasts) is sent at once if I leave the page or the dashboard; if that save fails, no toast can show (the page is gone) and the failure is logged with context (NFR Privacy). On success a toast reads "Peso guardado: 71.5 kg · Deshacer" and stays 8 seconds or until the next save replaces it; its timer pauses while the pointer or keyboard focus is on it, and "Deshacer" is reachable by keyboard within that time (D4). A release at the saved value saves nothing and shows no toast (assumption).
  - Given 71.0, when I drag to 71.5 and release, then one save and the toast. Given I flick and the needle coasts for 600 ms before settling at 73.4, then no save is sent at release or during the coast, and one save of 73.4 is sent when it settles. Given ArrowUp pressed at 0, 500 and 1,000 ms, then one save, at 1,600 ms.
  - Given ArrowUp pressed once and I open another page of the app 200 ms later, then the save is sent at once; given I leave while the needle coasts, then the value it was heading to is sent. Given the save sent on leaving fails, then no toast shows and the failure is logged with the operation and the error.
  - Given the toast appeared at t, then at t + 8 s it is gone and "Deshacer" is no longer offered. Given the pointer rests on it from t + 5 s to t + 20 s, then it is still shown at t + 20 s and gone at t + 23 s. Given I press Tab while it shows, then focus can reach "Deshacer" and the toast stays while it has focus.
- **REQ-10:** One record per day, the browser's local day (the server does not substitute its own, D11): a second save the same day overwrites that day's weight.
  - Given I save 71.5 and then 71.2 today, then today's weight is 71.2 and there is one record for today.
- **REQ-11:** "Deshacer" restores today's weight exactly: the earlier number if today had one, even when it lies outside 30–150 (D9), or no weight if it had none, leaving the day's other data (meals, water, exercise) untouched; the dial and limits follow the restored value. It undoes only the latest save that succeeded, restoring what today's record held just before it (REQ-17); the next save replaces the toast. After a successful Deshacer the toast closes and no other toast shows (the announcement of REQ-21 is not a toast). After Deshacer on a day that had no record, every readout is exactly as before the save, including Adherencia, Calorías, Proteína and their "—" states.
  - Given today had 71.0 and I saved 71.5, when I choose Deshacer, then today is 71.0 and the dial reads 71.0. Given today had none, W was 72.0 from Nov 10 and I saved 71.5, then after Deshacer today has no weight and the dial reads 72.0. Given no weight ever, then after Deshacer "—" and the needle at 50. Given 71.0, then 71.5, then 71.2, then Deshacer restores 71.5. Given today had 28.0 (stored earlier) and I saved 71.5, then Deshacer restores 28.0.
  - Given today had 71.0, I saved 71.5, and I saved 72.0 while the 71.5 save was still in flight, and both succeed, when I choose Deshacer, then today is 71.5. Given a successful Deshacer, then the toast closes and no other toast shows.
  - Given no daily logs in the period (all three read "—"), when I save a weight and then Deshacer, then Adherencia, Calorías and Proteína read "—" again.
- **REQ-12:** A failed save returns the dial to the last value saved successfully, shows the toast "No se pudo guardar tu peso. Intenta de nuevo." and leaves the limits unchanged; the failure is logged with context (NFR Privacy). Overlapping saves: REQ-17.
  - Given the save request fails after dragging to 71.5 from 71.0, then the dial reads 71.0 and the toast shows.
- **REQ-13:** On touch only the knob captures the finger; the rest of the card scrolls the page.
  - Given 390×844 and a vertical swipe starting on the card outside the knob, then the page scrolls and the weight is unchanged.
- **REQ-14:** The server accepts new weights only in 30–150 in 0.1 steps (a value such as 71.25 is rejected, not rounded); existing stored records are untouched. A Deshacer restore is its own operation, not a plain save: only for today (the browser's local day), only back to what today's record held before the save it undoes (a number, or no weight), only while today's weight is still the one that save wrote (REQ-18), and within the old 20–400 bound (D9); it carries the stored number unchanged, with no one-decimal check. A plain save never gets these exemptions; the operation's name and shape are left to the plan.  
  - Given a plain save of 150.5, 29.9 or 71.25, then it is rejected and nothing changes; 30.0 and 150.0 are accepted. Given a plain save of 28.0, then it is rejected; given Deshacer on a day that had 28.0 before the save, then 28.0 is stored. Given Deshacer on a day that had no weight, then the weight is cleared. Given a restore for a day other than today, or to 500 or 19.9, then it is rejected and nothing changes. Given Deshacer on a day that had a stored 28.04 before the save, then 28.04 is stored, unchanged.
- **REQ-15:** The four dials are the same size; the layout rules of REQ-9 and REQ-45 of `metric-dials` hold with the − / + buttons present. The readout, − / + and the line under the dial never clip, overlap or truncate each other in a compact tile.
  - Given each of the five sizes and 390×844, then no vertical scrollbar (compact: 2×2) and the four dials measure the same. Given Peso 150.0 kg at 360px, then "150.0 kg" shows in full with 44×44px − and + in place, none overlapping the readout or the dial. Given 938px and wider, the − and + on either side of the dial do not shrink or move the dial off-centre. Once US2 ships, given Aumentar 149.9 and W = 30.0, then "Meta 149.9 kg · faltan 119.9 kg" shows in full at 360px.
- **REQ-16:** A failed "Deshacer" leaves the value as saved (the save that the toast offered to undo stays; the two-tab rejection of REQ-18 also catches up to the stored weight), shows the toast "No se pudo deshacer. Intenta de nuevo." in place of the "Deshacer" toast, so "Deshacer" is not offered again (D4), and is logged with context (NFR Privacy).
  - Given I saved 71.5 over 71.0 and the Deshacer request fails, then today stays 71.5, the dial reads 71.5, the toast shows and no "Deshacer" is offered.
- **REQ-17:** The dial stays usable while a save is in flight, and the latest value wins: the dial never reverts to an earlier value when an older save finishes, and the stored weight ends as that of the latest successful save. One further save follows the later gesture (assumption).
  - Given a save of 71.5 is in flight over 71.0, when I turn to 72.0 and release, then the dial shows 72.0 throughout, and after both requests finish today's weight is 72.0 with one record for today.
  - Given the first save (71.5) fails and the second (72.0) succeeds, then the dial keeps 72.0, the stored weight is 72.0 and the error toast shows. Given the first succeeds and the second fails, then the dial returns to 71.5, which is stored, and the toast shows. Given both fail, then the dial returns to 71.0.
- **REQ-18:** Two browser tabs: for saves the last write wins, and the other tab catches up on its next refresh (a reload, or the next time that tab's data is refreshed) without an error. "Deshacer" never overwrites newer data: the server rejects a restore when today's weight is no longer the one that save wrote (D16, D18).
  - Given the dashboard open in tabs A and B with today's weight 71.0, when A saves 71.5 and then B saves 72.0, then the stored weight is 72.0; A shows 71.5 until its next refresh and then 72.0; neither shows an error.
  - Given the same, when A then chooses Deshacer, then the server rejects the restore (today's 72.0 is no longer A's 71.5), today's weight stays 72.0, A shows "No se pudo deshacer. Intenta de nuevo." with no "Deshacer" offered and its dial catches up to 72.0, and B shows no error and stays at 72.0.
- **REQ-19:** Focus and slider: the Peso knob and the − and + buttons show a visible focus indicator of at least 3:1 contrast in light and dark, never clipped by the tile. On wide screens (938px and up) − sits to the left of the dial and + to the right, with the dial staying centered; on the compact layout the plan places them, keeping − before + from left to right. Focus order follows the visual order: the period tabs, then "Bajar 0.1 kg" (−), the Peso knob, "Subir 0.1 kg" (+); the read-only dials take no focus (`metric-dials` REQ-2). Peso is exposed as a slider with its minimum, maximum and current value (`metric-dials` REQ-43).
  - Given focus on the period tabs, when I press Tab, then focus goes to "Bajar 0.1 kg", then the Peso knob, then "Subir 0.1 kg". Given 1280×800, then − is left of the dial, + is right of it and the dial's centre is the tile's centre (within 2px). Given each focused control in either theme, then its indicator measures at least 3:1 and is fully visible.
- **REQ-20:** At a limit: while dragging, the needle winds a little past the end with soft resistance and returns to the end on release, as the stock dial does; keys and wheel stop at the limit; the matching button is disabled (`aria-disabled`); the value does not change; if that button has keyboard focus or is being held when the limit is reached, keyboard focus is not lost (the mechanism is left to the plan).
  - Given 76.0 and limits 66–76, when I press + or ArrowUp, PageUp or End, then it stays 76.0 with + disabled and − enabled; when I drag past the end and release, then the needle returns and reads 76.0. Given I then move below the limit, then + is enabled again. The same at the minimum with −. Given + has keyboard focus (or is held) and the value reaches 76.0, then + becomes disabled and keyboard focus is still on the Peso card's controls, not on the page body.
- **REQ-21:** Results are announced politely to screen readers when they appear: "Peso guardado: 71.5 kg · Deshacer", "No se pudo guardar tu peso. Intenta de nuevo." and "No se pudo deshacer. Intenta de nuevo."; after a successful Deshacer, the Peso name and value (`metric-dials` REQ-43) are announced, for example "Peso, 71.0 kg". A new weight toast replaces the previous one.
  - Given a screen reader and a successful save, then the toast text is announced without moving focus. Given a successful Deshacer to 71.0, then "Peso, 71.0 kg" is announced.
- **REQ-22:** Transitions: after Deshacer, after a failed save returns the value, and after a save rescales the dial, the needle glides to its place and never jumps (instantly under reduced motion).
  - Given W = 80, Disminuir 70, when I save 68 and the scale changes from 65–85 to 63–73, then the needle glides to its new position with no jump. Given reduced motion, then it moves at once.

### US2 (P3): The goal on the Peso card
As the user, I want to see my goal and how far I am so that I know where I stand, and I want the assistant to say the same. Depends on US1 (the dial).

- **REQ-23:** The Peso dial shows a mark at G when G lies inside the visible scale, its ends included (assumption); no mark when G is outside the scale or there is no goal (D8).
  - Given W = 74.5, Disminuir 70 (scale 65–79.5), then the mark sits at 70. Given no goal, then no mark.
  - Given Disminuir 70 and W = 60 (an inherited goal far passed; scale 55–65), then 70 is outside the scale and no mark shows. Given Disminuir 70 and W = 65 (scale 60–70), then the mark sits at the end, 70.
- **REQ-24:** The line under the dial follows the last saved weight, rounded to tenths (D10); the goal and the distance drop a trailing ".0" (D10), while the dial readout keeps one decimal:
  - Goal not reached: "Meta 70 kg · faltan 4.5 kg" (Disminuir, G = 70, W = 74.5); "Meta 70 kg · faltan 10 kg" (W = 80.0); "Meta 70.5 kg · faltan 4.5 kg" (Disminuir, G = 70.5, W = 75.0); "Meta 80 kg · faltan 0.1 kg" (Aumentar, G = 80, W = 79.9).
  - Goal and no weight yet: "Meta 70 kg", with no "faltan" (D12).
  - Reached (at or below G for Disminuir, at or above for Aumentar): "Meta alcanzada" plus a link "Fijar nueva meta" (Disminuir 70 with W = 70.0 or 68.0; Aumentar 80 with W = 80.0 or 81.0).
  - Rounding: Disminuir 70 with a stored 70.04 reads "70.0" and "Meta alcanzada"; with a stored 70.06 it reads "70.1" and "Meta 70 kg · faltan 0.1 kg".
  - No goal (also after "Quitar meta"): "Sin meta", which links to the profile (`/perfil`).
  - Given I click "Fijar nueva meta" or "Sin meta", then the profile opens with "Meta de peso" in view.
- **REQ-25:** Reaching the goal changes nothing automatically (goal, direction, history); the old % progress is not shown anywhere on the tile.
  - Given Disminuir 70 and I save 69.8, then the goal stays 70 and no row is created.
- **REQ-26:** The assistant counts the goal as reached by direction, the same rule as REQ-24, with the weight rounded to tenths first (D10): its latest weight is at or below G for Disminuir, at or above G for Aumentar. The direction is the one of `metric-dials-goal` REQ-7 (latest history row, inferred when there is none); with no goal there is no direction and nothing is reached. This replaces the assistant's former rule (progress from the first weight ever); this feature amends `specs/assistant-data-scope/spec.md` REQ-19 (still the old rule: progress from the first weight reaches 100%, ratio >= 1, "Te faltan 0 kg", link to `/`) to this rule: reached by direction, weight rounded to tenths, direction per `metric-dials-goal` REQ-7, no "Te faltan 0 kg" sentence (D10); editing that file is a planned task of this feature (Approvals).
  - Given first weight 60, now 80 and Disminuir 70, then the card reads "Meta 70 kg · faltan 10 kg" and the assistant says "Te faltan 10 kg para tu meta de 70 kg."; the goal is not reached in both places.
  - Given Aumentar 80 and W = 81.0, then the card reads "Meta alcanzada" and the assistant "¡Ya alcanzaste tu meta de 80 kg!". Given no goal, then the card reads "Sin meta" and the assistant "No has fijado meta de peso.".
  - Given Disminuir 70 and a stored 70.04, then both say the goal is reached; given a stored 70.06, then the card reads "faltan 0.1 kg" and the assistant "Te faltan 0.1 kg para tu meta de 70 kg.".
- **REQ-27:** The goal never relies on colour alone: the mark has its own shape or position, distinct from the ticks, and the line under the dial states the goal in words (REQ-24); "Sin meta" and "Fijar nueva meta" look like links.
  - Given the card in greyscale, then the mark is still told apart from the ticks. Given a goal of 70, then the line reads "Meta 70 kg" whether or not the mark is seen.

## Edge cases and errors

- Before the first weight: "—", needle at 50 (REQ-3). Stored weight outside 30–150 or a scale under 5 kg: REQ-6, REQ-4. Failed save: REQ-12. Failed Deshacer: REQ-16.
- Deshacer when today had no record, or had one, and saving twice in a day: REQ-10, REQ-11. A save in flight while the user turns again: REQ-17. Two browser tabs: REQ-18. Leaving with a pending save: REQ-9.
- Passing the goal: the window follows (REQ-4); an inherited goal already passed stays active (`metric-dials-goal` REQ-4); reached state (REQ-24, REQ-26). Removing the goal: the card reads "Sin meta" (REQ-24).
- Keyboard, wheel, touch: REQ-7, REQ-13, REQ-19, REQ-20. Widths and window sizes: REQ-15.
- A device with a wrong clock: the browser's date is trusted (D11). An out-of-date page sending a weight outside 30–150 is a plain save and is rejected (REQ-14, REQ-12).

## Non-functional requirements

- Accessibility: the Peso knob, − and + are keyboard operable with a visible focus (REQ-19); name and value reach assistive tech (`metric-dials` REQ-43); contrast per `metric-dials` REQ-44 in light and dark, now also for the goal mark and focus indicator; results announced politely (REQ-21).
- Motion: honours `prefers-reduced-motion` as the stock dial does.
- Precision: weights and distances are computed in tenths of a kilo with no floating-point artifacts (71.3 − 70.1 shows 1.2); a stored weight is rounded to tenths, half up, before the reached rule and the distance (D10).
- Format: kg use a period everywhere (D12). The dial readout shows one decimal without unit ("71.5"; the unit is in the tile name "Peso (kg)"); the Peso line drops a trailing ".0" (REQ-24).
- Privacy: failure logs carry the operation and the error, never a weight or goal value; nothing is sent outside the app.
- Errors are never swallowed (constitution 6). Breakpoints 937/938 only (CLAUDE.md).

## Test expectations

- Unit tests (fail-first, `tests/unit/`): REQ-4 limits for every row, clamp, widening and the narrow examples; REQ-5 recompute rule; REQ-14 validation, including restore versus plain save; REQ-24 and REQ-26 reached rule, rounding, formats and distance, including the shared example (60, 80, Disminuir 70); REQ-11 restore logic; REQ-9 gesture grouping (600 ms, settle, flush on leaving) and REQ-8 hold schedule (400 ms, then 100 ms); REQ-7 PageUp step and clamps; REQ-23 mark inside, at the end and outside; REQ-17 and REQ-18 ordering of overlapping saves.
- E2E (constitution 1): a final Playwright test passes for the behaviour. Rewrite the Peso-editor tests this breaks, and add new ones for Peso edit with Deshacer (success, failure, 8-second expiry and pause), limits and focus order, the goal line, mark and "Sin meta" link, the assistant reached rule, two tabs, a save in flight, and the 360, 937, 938 and five-size fits.
- Screenshots at the five sizes and compact go to the user before the final gate.

## Assumptions

- "Sin meta" is itself the link; the line follows the saved weight, not the turning value; Deshacer is single-level and the next save replaces its toast.
- Reduced-motion and the Android vibration are inherited from the stock dial unchanged; a cancelled pointer gesture settles like a release, as in the stock dial.
- − / + are disabled at the limits (REQ-20); not decided by the user. A release at the saved value saves nothing and shows no toast (REQ-9); one further save follows a turn made while a save is in flight (REQ-17); leaving during a coast sends the value the needle is heading to.
- The goal mark is shown when G sits exactly at an end of the scale (REQ-23); "phones" means the compact layout (≤937px).
- Derived from decisions, not asked: Peso signals that it turns through the grab cursor on its knob and its visible − / + buttons, with no tooltip; no hint appears at a temporary limit, because the scale re-opens after the save; the knob's touch target is at least 44px on compact; 200% zoom and landscape reflow are checked in the plan.
- The user approved the capitalisation as written: "Meta 70 kg" at the start of the Peso line.
- The "Métricas" card keeps its black tone in both themes, so the orange accent is checked against black in light and dark.
- REQ-19 to REQ-22 derive from accessibility practice and the data and UX checklists of `metric-dials`, not from a question put to the user.

## Open questions

- None.

## Progress

- [x] US1 (P1): Peso edited on the dial (REQ-1 to REQ-22)
- [x] US2 (P3): goal mark, line and assistant reached rule (REQ-23 to REQ-27)

## Change log

| Version | Date | Change |
|---|---|---|
| 1.0 | 2026-11-23 | Initial spec, split from `specs/metric-dials/spec.md` US3 and US4 (27 REQs renumbered; map in decisions.md) |
| 1.1 | 2026-11-23 | MINOR: Approvals add a migration (a column for the replaced weight, so the server verifies "Deshacer", REQ-11/REQ-14) and the hard delete of today's record on Deshacer as an authorized exception to soft delete (D16, D17); no REQ behavior changed |
| 1.2 | 2026-11-23 | MINOR (user decisions, D18, D19): REQ-18 second example, "Deshacer" after another tab's save is rejected and the tab catches up (REQ-14, REQ-16 aligned); REQ-19 − left and + right of a centered dial on wide screens, focus order tabs, −, knob, + (REQ-15 aligned); REQ-8 and REQ-20 say `aria-disabled` |
| 1.3 | 2026-12-15 | MINOR, authorized by the user at the `profile` Gates 1 and 2: REQ-24, "Sin meta" and "Fijar nueva meta" open the profile, where the goal is now edited (`profile` REQ-11) |

## Approvals

Needed at the plan gate (Always ask):

- Dependencies: none (`motion` and the dial came with `metric-dials` US1).
- Migrations: authorized by the user (2026-11-23): a nullable column on the daily record for the replaced weight (the plan names it), so the restore of REQ-14 can verify on the server that it only restores what today's record held before the save (D16).
- Storage exception: authorized by the user (2026-11-23): on Deshacer, today's daily record is hard-deleted, only when the undone save created it and it holds nothing else (it has no `deleted_at` and is not in the Papelera); the restore runs in one transaction (D17).
- Env/CI: none.
- API contract: new weights limited to 30–150 in 0.1 steps on the server, and a new restore operation for "Deshacer" (REQ-14); the plan names it.
- Amendment to apply: this feature edits `specs/assistant-data-scope/spec.md` REQ-19 (reached-by-direction rule, tenths rounding, drop "Te faltan 0 kg", direction per `metric-dials-goal` REQ-7) as a task of US2, with the assistant code change (REQ-26); that file still holds the old rule until then.
