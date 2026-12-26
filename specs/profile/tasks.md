# Tasks: Profile

**Spec:** [spec.md](spec.md) · **Decisions:** [decisions.md](decisions.md) · **Plan:** [plan.md](plan.md)

> Full lane. Each batch ends with `npm run check`, its affected e2e and one commit. US2 and US3 are detailed when they start.

## Approvals

Actions that need the user's yes, one line each with a reason:

- **Database migration on the real database** (T003): adds `users.avatar`, `profiles` and `body_measurements`, to store the new data. Only adds; applied with `prisma migrate deploy` after a backup in `data/backups/`.
- **Login change** (T009): signing in stops overwriting name and email, or profile edits would be lost (auth).
- **Remove the `PUT /api/goals` route** (T016): its only caller, the form in Configuración, moves to the profile.
- **Amend three implemented specs** (T017): `metric-dials-goal`, `metric-dials-peso` and `assistant-data-scope` say the goal is in Configuración.
- No dependencies, CI or environment changes.

## Phase 1: Foundational (blocks all stories)

Batch A, data. Commit: `T001-T003`.

- [x] T001 [found] Keep the new tables out of the committed snapshot and delete their rows with the e2e user (scripts/e2e-snapshot.ts, tests/e2e/assistant-helpers.ts)
- [x] T002 [found] Add `avatar`, `Profile` and `BodyMeasurement` to the schema and write the migration from an offline diff (prisma/schema.prisma, prisma/migrations)
- [x] T003 [found] Back up, apply with `prisma migrate deploy`, regenerate the client, check that row counts are unchanged, and tell the user to restart `next dev` (no file)

## Phase 2: US1 (P1) The Perfil page

Batch B, rules. Commit: `T004-T005`.

- [x] T004 [US1] Failing unit tests for the rules, cites REQ-2, REQ-5, REQ-6, REQ-7, REQ-9, REQ-10, REQ-12, REQ-13 (tests/unit/profile.test.ts)
- [x] T005 [US1] Profile rules, cites REQ-2, REQ-5, REQ-6, REQ-7, REQ-9, REQ-10, REQ-12, REQ-13 (src/lib/profile.ts)

Batch C, server. Commit: `T006-T008`, then `T009` on its own.

- [x] T006 [US1] Failing tests: body schema, fail hook, and the API group (records, all-or-nothing, other users, privacy, login), cites REQ-6, REQ-8, REQ-9, REQ-10, REQ-12, REQ-13, REQ-16, REQ-17 (tests/unit/schemas.test.ts, tests/unit/test-hooks.test.ts, tests/e2e/profile.spec.ts)
- [x] T007 [US1] Extract the weight write unchanged and run `metric-dials-peso` e2e, cites REQ-8 (src/lib/server/day-weight.ts, src/app/api/daily-logs/[date]/route.ts)
- [x] T008 [US1] `readProfile`, `profileSchema`, the fail hook and the route, cites REQ-6, REQ-8, REQ-9, REQ-10, REQ-12, REQ-13, REQ-16 (src/lib/server/profile.ts, src/app/api/profile/route.ts, src/lib/validation/schemas.ts, src/lib/server/test-hooks.ts)
- [x] T009 [US1] Login writes name and email only when it creates the account, cites REQ-17 (src/app/api/auth/login/route.ts)

Batch D, page. Commits: `T010-T012`, `T013`.

- [x] T010 [US1] Failing e2e for the page: smoke path, menu, general data, picture, plan row, values, save, refusals, failure, keyboard, sizes and themes, cites REQ-1, REQ-2, REQ-3, REQ-4, REQ-5, REQ-7, REQ-12, REQ-13, REQ-14 (tests/e2e/profile.spec.ts, tests/e2e/dashboard.spec.ts)
- [x] T011 [US1] Picture component, menu item and route name, cites REQ-1, REQ-3 (src/components/nutrio/Avatar.tsx, src/components/nutrio/TopBar.tsx, src/components/app/navigation.ts, src/components/app/AppShell.tsx, src/app/(dashboard)/layout.tsx, src/components/nutrio/shell.css)
- [x] T012 [US1] Page, form state, save bar and "Información general", cites REQ-1, REQ-2, REQ-3, REQ-4, REQ-12, REQ-13, REQ-14 (src/app/(dashboard)/perfil/page.tsx, src/components/profile)
- [x] T013 [US1] "Medidas corporales" with the seven values, record lines and the goal, cites REQ-5, REQ-6, REQ-7, REQ-8, REQ-9, REQ-10 (src/components/profile/BodyCard.tsx, src/components/profile/NumberField.tsx)

Batch E, the goal moves. Commit: `T014-T017`.

- [x] T014 [US1] Update the link tests to `/perfil#meta-de-peso` so they fail, cites REQ-11 (tests/unit/chat-metrics.test.ts, tests/e2e/assistant-progress.spec.ts, tests/e2e/assistant-a11y.spec.ts, tests/e2e/metric-dials-peso.spec.ts)
- [x] T015 [US1] Port the goal API and form tests to the profile, keeping their ids, cites REQ-9, REQ-11 (tests/e2e/weight-goal.spec.ts, tests/unit/schemas.test.ts)
- [x] T016 [US1] Point the three links to the profile and delete the old form, its CSS, route and schema, cites REQ-11 (src/lib/domain/chat-metrics.ts, src/components/nutrio/PesoTile.tsx, src/app/(dashboard)/settings/page.tsx, src/components/settings, src/app/api/goals)
- [x] T017 [US1] Amend the three specs with a version and a change-log row each, cites REQ-11 (specs/metric-dials-goal/spec.md, specs/metric-dials-peso/spec.md, specs/assistant-data-scope/spec.md)

Batch F, leaving and privacy. Commits: `T018-T020`, `T021`.

- [x] T018 [US1] Failing e2e for discard, undo and the ways out, back button first, cites REQ-15 (tests/e2e/profile.spec.ts)
- [x] T019 [US1] Leave guard; stop and ask if the back button is not reliable, cites REQ-15 (src/components/profile/useLeaveGuard.ts, src/components/app/feedback.tsx, src/components/app/AppShell.tsx)
- [x] T020 [US1] "Descartar" with "Deshacer" for 8 seconds, cites REQ-15 (src/components/profile/ProfileView.tsx)
- [x] T021 [US1] Privacidad text and date, with its test, cites REQ-16 (src/app/privacidad/page.tsx, tests/e2e/profile.spec.ts)
- [x] T022 [US1] Story check: `spec-check profile --tests --story US1`, `@profile`, `@metric-dials-goal` and `@smoke` e2e, screenshots reviewed with `ui-review`, then the checker, because later stories build on the migration and the login change, cites REQ-16, REQ-17 (no file)

**Done when:** T022 passes and US1 is committed.

## Phase 3: US2 (P2) The figure, the dials and the ruler

Batch G, the figure. Commit: `T023-T025`.

- [x] T023 [US2] Failing unit tests for the geometry and for the dial window, cites REQ-18, REQ-20 (tests/unit/profile-figure.test.ts)
- [x] T024 [US2] Failing e2e for the figure, the dials and the ruler, cites REQ-18, REQ-19, REQ-20 (tests/e2e/profile.spec.ts)
- [x] T025 [US2] Geometry, canvas and figure with its labels, highlight, turning and text alternative, cites REQ-18, REQ-19 (src/components/profile/figure-geometry.ts, src/components/profile/figure-canvas.ts, src/components/profile/BodyFigure.tsx, src/components/profile/BodyCard.tsx, src/components/profile/profile.css)

Batch H, the dials and the ruler. Commit: `T026-T027`.

- [x] T026 [US2] Weight dials and ruler over the draft, cites REQ-20 (src/components/profile/WeightDial.tsx, src/components/profile/HeightRuler.tsx, src/components/nutrio/DetentDial.tsx, src/components/profile/BodyCard.tsx)
- [x] T027 [US2] Story check: `spec-check profile --tests --story US2`, `@profile` and `@metric-dials-peso` e2e, frame rate while dragging, screenshots reviewed with `ui-review`, cites REQ-18, REQ-19, REQ-20 (no file)

## Phase 4: US3 (P3) Medirme

Batch I, Medirme. Commit: `T028-T032`.

- [x] T028 [US3] Failing unit tests for the slider keys, the value Medirme opens on and where the tape settles, cites REQ-21, REQ-23 (tests/unit/profile.test.ts)
- [x] T029 [US3] Failing e2e: opening and the three ways back, the list, next and previous, help and zoom, the tape, refusals, sizes and keyboard, cites REQ-21, REQ-22, REQ-23 (tests/e2e/profile.spec.ts)
- [x] T030 [US3] Shared field props and goal direction; value names that open the mode, cites REQ-21 (src/components/profile/fields.ts, src/components/profile/GoalDirection.tsx, src/components/profile/BodyCard.tsx, src/components/profile/NumberField.tsx)
- [x] T031 [US3] Medirme with its list, reading, zoomed figure and way back, cites REQ-21, REQ-22 (src/components/profile/Medirme.tsx, src/components/profile/ProfileView.tsx, src/components/profile/useLeaveGuard.ts, src/components/profile/figure-canvas.ts)
- [x] T032 [US3] The tape, cites REQ-23 (src/components/profile/MeasuringTape.tsx, src/components/profile/tape-canvas.ts)

## Phase 5: Close

- [x] T033 [US3] Full e2e once, `spec-check profile --tests`, `ui-review` of the screenshots, then the checker over the whole feature, cites REQ-21, REQ-22, REQ-23 (no file)
