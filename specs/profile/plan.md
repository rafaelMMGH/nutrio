# Plan: Profile

**Spec:** [spec.md](spec.md) · **Version:** 1.0 · **Decisions:** [decisions.md](decisions.md) · **Tasks:** [tasks.md](tasks.md)

> Budget: ~150 lines. The *how*. US1 is detailed; US2 and US3 have their direction here and get their tasks when each one starts. Checked against the code of 2026-12-15.

## Approach

Three layers, as the weight goal already works: pure rules in one client-safe module, one route that applies them in one transaction, one form that applies the same rules before sending.

- **One read and one write.** `readProfile(user)` builds everything the page needs; the page renders it and `PUT /api/profile` returns it after a save, so the form never guesses what was stored. `router.refresh()` then updates the top bar.
- **The form is a draft over the saved profile.** State is `saved` (a `ProfileData`) and `draft` (the text of each field). `changesOf(saved, draft)` is the only definition of "changed": it feeds the counter, the checks, the request body and the leave warning. The goal and its direction are one change. Text is compared after parsing, so "92.0" equals 92.
- **Private by construction (REQ-16).** Birth date, height and notes go in a new `profiles` table, not in `users`: `getSessionUser` includes the whole user row, which then travels to `/api/auth/me`, the layout and the assistant. Only the picture is a `users` column, because the top bar needs it. This refines the "nullable … for the user" line in decisions.md.
- **The goal moves, it is not copied.** The rules stay in `weight-goal.ts`. The write in `/api/goals` moves into the profile route, and the old route, its schema, `WeightGoalForm` and its CSS are deleted: the form was the route's only caller.
- **Weight has two callers,** the dashboard dial and the profile, so its transaction (row lock, `replaced_weight_kg`, one timestamp for a created row) is extracted from `/api/daily-logs/[date]` into one function.

## Components

| Component | Change | Files |
|---|---|---|
| Profile rules | new | src/lib/profile.ts |
| Profile read and write | new | src/lib/server/profile.ts, src/app/api/profile/route.ts, `profileSchema` in src/lib/validation/schemas.ts |
| Weight write | extracted | src/lib/server/day-weight.ts; src/app/api/daily-logs/[date]/route.ts calls it |
| Login | modified | src/app/api/auth/login/route.ts |
| Page | new | src/app/(dashboard)/perfil/page.tsx |
| Form | new | src/components/profile/ProfileView.tsx (state, save bar), GeneralCard.tsx, BodyCard.tsx, NumberField.tsx, AvatarPicker.tsx, profile.css |
| Leave warning | new | src/components/profile/useLeaveGuard.ts; src/components/app/feedback.tsx (`confirmDialog` gets a cancel label), src/components/app/AppShell.tsx (logout asks first) |
| Picture | new | src/components/nutrio/Avatar.tsx, used by TopBar.tsx and the page |
| Account menu | modified | src/components/app/navigation.ts ("Perfil" first, `/perfil`), shell.css (menu height for 4 rows: 168px becomes 224px) |
| Goal links | modified | src/lib/domain/chat-metrics.ts (2), src/components/nutrio/PesoTile.tsx: `/perfil#meta-de-peso` |
| Configuración | modified | src/app/(dashboard)/settings/page.tsx loses the goal; WeightGoalForm.tsx, weight-goal.css and src/app/api/goals deleted |
| Privacidad | modified | src/app/privacidad/page.tsx |
| E2E data | modified | scripts/e2e-snapshot.ts, tests/e2e/assistant-helpers.ts |

## Data model

One migration, `<timestamp>_profile`. It only adds:

- `users.avatar TEXT NULL`: a key of the 7 food icons, or null for the initial.
- `profiles`: `user_id` (primary key, FK to users), `seq` SERIAL, `birth_date DATE NULL`, `height_cm INTEGER NULL`, `notes TEXT NULL`, `created_at`, `updated_at` TIMESTAMPTZ(3).
- `body_measurements`: `id`, `seq` SERIAL, `user_id` FK, `date DATE`, `chest_cm`, `waist_cm`, `arm_cm`, `thigh_cm` DOUBLE PRECISION NULL, `created_at`, `updated_at`; unique (`user_id`, `date`).

Measurements are read `ORDER BY seq`; "latest" is by `date`, never by `seq`, as the goal history does with months. Neither table has `deleted_at` (decisions, Constraints). They stay out of `AppDb`, like `weight_goal_months`: one route and one page read them. `AppUser` gains `avatar?: string | null`; optional, so fixtures and `data/db.json` need no change.

**Applying it.** DDL generated offline with `prisma migrate diff`, then: (1) back up with `pg_dump` into `data/backups/` (gitignored); (2) `npx prisma migrate deploy`, which applies pending migrations only and never offers a reset; (3) `npm run db:generate`. It is applied before any code that reads it lands, because the signed-in pages on :3000 select every `users` column and would fail without `avatar`. The user restarts `next dev` once, since it keeps the old Prisma client in memory. **Undo:** drop the two tables and the column; no existing data changes.

**E2E snapshot (found while planning).** `npm run e2e:snapshot` copies every table of the real database into files committed to git, and anonymizes only names and emails. `profiles` and `body_measurements` join its `SKIP_TABLES`, or notes, birth date and measurements would be committed.

**Import.** `npm run db:import -- --replace` truncates every table, so it would erase the profile data too; `data/db.json` cannot restore it.

## Interfaces

- **`GET`**: none. The page calls `readProfile` on the server.
- **`PUT /api/profile`**, session user only:
  - Body: `{ today: "YYYY-MM-DD", changes: { name?, email?, avatar?, activity_goal_days?, birth_date?, notes?, height_cm?, weight_kg?, goal?: null | { kg, direction }, chest_cm?, waist_cm?, arm_cm?, thigh_cm? } }`. `.strict()`, at least one change; `today` must be a real calendar date. `null` is allowed only for avatar, birth date, notes, height and goal (REQ-7).
  - Checks: zod for shape, then `validateProfile(changes, { weight, today })`, the function the form uses. The goal is checked against `changes.weight_kg ?? latest weight` (REQ-10). A refusal is a 400 and nothing is written.
  - Write, one `prisma.$transaction`: `users` first, always touching `updated_at`, so its row lock puts overlapping saves in order; then `profiles` (upsert), the goal's month row (year and month from `today`), today's weight, today's measurements (upsert, changed columns only). Any error rolls everything back and is a logged 500.
  - Response: `{ profile: ProfileData }`.
- **`ProfileData`**: name, email, avatar, activity_goal_days, birth_date, height_cm, notes, `weight: { kg, date } | null`, `goal: { kg, direction } | null`, `goalRow`, and per measurement its last two records `{ date, value }[]`.
- **`src/lib/profile.ts`** (pure): `LIMITS`, `AVATARS`, `parseNumber` (comma or point), `ageOn`, `stepValue` (start value from empty, stops at the limits), `changesOf`, `validateProfile` (messages in page order), `recordLine` (REQ-6 line), `shortDate`. Goal rules and month names come from `weight-goal.ts`.
- **`saveDayWeight(tx, userId, date, kg)`** (`day-weight.ts`): today's code moved as it is; returns the log and the replaced weight.
- **Login**: an existing user only gets a new session; name and email are written only in the branch that creates the first user.
- **Test hook**: `x-e2e-fail: profile` replaces `goals`, and throws after the last write inside the transaction, so the test proves the rollback (REQ-12).

## Page

- **Layout:** proposal A. From 938px two cards side by side, "Información general" on the surface colour and "Medidas corporales" on sky; below that, one column. Classes start with `pf-` (`.nt-profile` is the top bar's menu). Tokens are the existing `--nt-*`; text on sky uses `--nt-on-accent`. `.pf` joins the Urbanist font rule in `tokens.css`.
- **US1's body card** holds the seven fields, Objetivo and "Quitar meta", without the figure's space, so it does not look unfinished.
- **NumberField:** `type="text" inputmode="decimal"`, − / + as 44px buttons with `createHold` from `peso-logic.ts`; leaving the field reformats a valid value, or restores the saved one if emptied (REQ-7).
- **Today** is read after mount (`useToday`), so the age, record lines and "heredada de" never differ between server and browser; the save reads the date again.
- **Save bar:** in the page header; up to 937px, while there are changes, fixed above the bottom navigation. `aria-disabled`, not `disabled`, so focus is kept. "Deshacer" after "Descartar" is a sonner action with an 8-second duration that restores the draft.
- **`#meta-de-peso`** is the goal's group, with `scroll-margin-top`.

## Leaving with unsaved changes (REQ-15)

`useLeaveGuard(dirty)` covers the four ways out. Inside the app every navigation is a link except logout (`router.push` is used only by Modo Cocina, login and logout):

- **Links:** a capture-phase click listener on `window`. For a plain left click on a same-origin link to another page it calls `preventDefault` (Next's `Link` skips a prevented click, `link.js:310`), asks, and on "Salir sin guardar" calls `router.push`. Modified clicks and new tabs pass.
- **Logout:** `confirmLeave()`, a module function registered by the guard, as `confirmDialog` is; `AppShell` awaits it first.
- **Back:** when the first change appears, one extra history entry for the same URL is pushed. Going back lands on the same page, still mounted, and the question shows; "Seguir editando" pushes the entry again, "Salir sin guardar" goes back once more. With nothing unsaved, the same handler goes back once more by itself, so one press is always enough.
- **Close or reload:** `beforeunload`.

## Later stories (direction only)

- **US2:** three pieces over the same draft, none of which stores anything.
  - **Figure:** `figure-geometry.ts` is pure (`bodyOf` picks what to draw, `slices` turns circumferences into horizontal slices) and unit-tested; `figure-canvas.ts` draws and eases it, one animation frame at a time and only while something moves; `BodyFigure.tsx` is the React shell: the canvas is an image with a text alternative, and the four labels are drawn over it with leader lines. A value that is empty or out of its limits draws the saved one, or the start value.
  - **Weight dials:** `WeightDial.tsx` over `DetentDial` in slider mode, with the other weight as its mark. The dial shows a 30 kg window; `dialWindow` moves it when the value nears an end, never during a gesture, so the whole 30 to 150 range is reachable. `DetentDial` gets an optional `page` (ten steps, NFR Accessibility); the dashboard keeps its own.
  - **Ruler:** `HeightRuler.tsx`, a slider over the full range. Touch changes it on a sideways move or a tap, so scrolling the page over it does not.
  - **Layout:** the two cards stack below 1280px, because the figure needs its own column; inside the card the figure goes above the form by container width.
- **US3:** Medirme takes the place of the two cards inside the same form, so the draft, the state, "Guardar" and "Descartar" are the same ones, not copies. The cards stay mounted and hidden: what opened the mode keeps its place for the focus, and the scroll position is put back on closing.
  - **Back:** the leave guard already keeps one extra history entry while there are changes; it now also keeps it while the mode is open. Back with the mode open closes it; only then does back ask or leave. One entry, not two.
  - **Refusals:** a refused value opens on its value in the mode; a refused general field closes the mode and gets the focus on the page.
  - **Shared pieces:** `fields.ts` gives each value's props (stored value, line, error, start) to the page and to the mode; `GoalDirection.tsx` is the Objetivo choice with "Cambiar a…", used by both.
  - **Tape:** `tape-canvas.ts` (drag, inertia, settling, the saved mark), `MeasuringTape.tsx` (slider semantics). The figure gets a zoom per measurement.

## Dependencies

| Dependency | Reason | Needs approval |
|---|---|---|
| none | | |

## Testing strategy

- **Unit, failing first:** `tests/unit/profile.test.ts` for limits, steps, comma, age on and around the birthday, record line, changes count, refusals and the goal against the weight on screen (REQ-2, 5, 6, 9, 10, 12, 13); `schemas.test.ts` for the body; `test-hooks.test.ts`; `chat-metrics.test.ts` for the new links.
- **E2E `tests/e2e/profile.spec.ts`, `@profile`,** with its own user (`createChatUser`), in two groups. API: records per day, only changed columns, all-or-nothing with the fail hook, another user untouched, no private field in `/api/auth/me` or in the assistant's answer, no value in the log. Page: one `@smoke` path (edit, save, reload), the top bar picture, the goal links, the four ways out, a failed save, focus on the first refusal, keyboard, 360px and 1440px in light and dark.
- **Existing goal tests:** `weight-goal.spec.ts` covers rules that still hold. Its API and form tests are ported to the new route and page keeping their `metric-dials-goal/REQ-n` ids; only those about the old place or old toasts are removed.
- **Login (REQ-17):** the e2e main user keeps the name stored in the seed ("Usuario Demo") instead of taking the form's. No test found depends on the old name; the full run confirms it. The empty-database case runs the login's create branch against a throwaway database, or, if that proves too costly, is stated as a code-read check in the commit (constitution 1).

## Risks

| Risk | Impact | Mitigation |
|---|---|---|
| Code that reads the new column runs before the migration | Every signed-in page on :3000 fails | Migration applied first, in its own commit; backup before it |
| The back-button entry conflicts with Next's router | Lost edits or a stuck back button | Built and tested before the rest of the guard; if it is not reliable in Chromium, stop and ask rather than ship it |
| The weight extraction changes the dashboard's Deshacer | Wrong weight restored | The code moves unchanged; `metric-dials-peso` e2e runs in the same batch |
| Personal data leaks through a shared object | Privacy | Separate tables; tests read `/api/auth/me`, the assistant and the logs |
| An old tab still calls `/api/goals` | A save that fails | It gets a 404 and the existing failure toast; a reload fixes it |

## Constitution check

- [x] 1 Tests prove behavior: unit first, Playwright for the page.
- [x] 2 Specs are the source of truth: the three affected specs are amended in the commit that moves the goal.
- [x] 3 No speculative abstraction: `saveDayWeight` and `Avatar` have two uses each; the US2 and US3 pieces are not prepared for.
- [x] 4 No dependencies. 5 No secrets: the backup stays in a gitignored folder.
- [x] 6 Errors are logged with the operation only. 7 One concern per commit (batches in tasks.md).
