# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

Personal, self-hosted Next.js 15 (App Router, React 19) app that parses a nutritionist's PDF plan into a meal schedule, recipe book and shopping list, backed by PostgreSQL through Prisma 7. UI copy is in Spanish (Mexico); keep it that way.

## Commands

```bash
npm run dev                    # dev server on :3000 (usually already running; see below)
npx tsc --noEmit               # type check
npm run lint                   # eslint (flat config, eslint.config.mjs)
npm run check                  # tsc + lint + unit tests; run before handing work back
npm run test:e2e               # Playwright suite (clones the DB, own next dev on :3200)
npx playwright test -g "name"  # single e2e test by title
npm run test:e2e:report        # open last HTML report
npm run db:migrate             # create + apply a migration (any schema change needs one)
npm run db:generate            # regenerate Prisma client into src/generated/prisma (gitignored; also runs on postinstall)
npm run db:import -- --replace # reload the legacy data/db.json into Postgres
```

`eslint-suppressions.json` is the lint baseline of pre-existing violations and only shrinks: fix the code, then run `npx eslint . --prune-suppressions` (lint fails on stale suppressions). Never add to it with `--suppress-all`.

`DATABASE_URL` lives in `.env.local`; `prisma.config.ts` loads it for the Prisma CLI.

## Working without disturbing the user's environment

- The user keeps `next dev` running on :3000 against their real data. Do not run `next build` in place: it rewrites the shared `.next`. To check a production build, copy the project to a scratch dir (symlink `node_modules`) and build there.
- The e2e suite is safe: global setup clones the DB into the template `<name>-e2e` (needs `psql`/`pg_dump`) and creates `<name>-e2e-<i>` from it for each of 3 workers (`E2E_WORKERS=1` runs serially); each worker `i` has its own `next dev -p 3200+i` with `NEXT_DIST_DIR=.next-e2e-<i>` and signs in through the login form, and teardown drops all the databases. Files run in parallel, tests inside a file in order, `sql()` and `baseURL` follow the worker's `parallelIndex`, and any console error or failed API call fails the test.
- `@playwright/test` is pinned to 1.63.0 and `unpdf` to exactly 1.7.0 (newer versions require Node 22; this machine runs Node 24). Prisma is pinned to 7.x for the same reason.

## Hard rules

**Storage invariants** (each one caused silent data/display bugs when broken):
- Every table has a `seq` autoincrement column and every read orders by it; the UI depends on insertion order and many rows share a `created_at` millisecond.
- JSON columns are `json`, not `jsonb` — jsonb re-sorts object keys and reorders macros/equivalents in the UI.
- `src/lib/storage/pg.ts` pins the pg session to UTC; the server's default timezone would shift every timestamp.
- Deletion is soft (`deleted_at`); the Papelera (`/trash`) restores plans, recipes, lists and templates. Filter `!deleted_at` in queries.

**Breakpoints.** The compact layout applies up to 937px: write `@media (max-width: 937px)` and, for the counterpart, `@media (min-width: 938px)`. Tailwind's `md` is set to 938px to match. Do not introduce 760, 767 or 768. Wider tiers (1023, 1279/1280) and component-specific breakpoints stay as written.

Before changing storage, domain logic, API routes, auth, PDF parsing, the assistant or UI layout, read [`docs/architecture.md`](docs/architecture.md).

## Principles

Non-negotiable rules live in [`CONSTITUTION.md`](CONSTITUTION.md). The checker agent checks work against them, and violations are blocking.

## Always ask

No agent or teammate performs these without the user's explicit yes:

1. Push, force-push, or delete branches
2. Add or upgrade dependencies (versions are pinned for Node 24; see above)
3. Modify CI/CD, deployment, environment, or secret files (`.env.local`)
4. Database migrations or destructive data commands (`npm run db:migrate`, `db:import -- --replace`)
5. Open PRs or post PR comments

## Spec-driven workflow

- Workflow mode: solo
- Story checkpoints: off
- E2E full suite: local
- Open features limit: 2
- Usage limits: tight (the plan's cap is often reached); finish the unit in progress before starting another, and use Opus only when it changes the outcome
- Subagents: I ask for them. When the orchestrator's rules call for explorer, worker, deep-worker or checker, spawn it without waiting for another request.

Sessions start as the `orchestrator` agent. Every request gets the smallest process its risk allows (ODD entry):

- **Inline**: small, low-risk changes that pass the diff test (resumable from the request plus `git diff`, one meaningful step). The orchestrator does them itself, test first, no subagents, no document; the commit body carries Cause/Fix/Test.
- **Lite**: substantial work with no risk topic. One document, `specs/<feature>/feature.md` (Request log verbatim, Specs, Decisions, Approach, Tasks), ≤ 15 REQs, one gate.
- **Full** (SDD): risk topics (data model, migrations, the storage hard rules, auth, privacy, API contracts, dependency/CI/env changes) or more than 15 REQs. `spec.md`, `decisions.md`, `plan.md`, `tasks.md`, ≤ 30 REQs, two gates.

- The orchestrator does most work itself and delegates when another context is better at the job: explorer (Haiku, read-only lookups), worker (Sonnet, fresh context or parallel units), deep-worker (Opus, hard design and debugging), checker (Sonnet, independent completion check, cannot edit code). Handoffs carry goal, reason, done criteria and document paths, never summaries.
- Role know-how lives in skills any agent can load: `write-spec`, `plan-work`, `review-change`, `investigate`, `lean-change`, `ui-review` (in `.claude/skills/`).
- Finished work is checked once against its requirements: the orchestrator rereads low-risk diffs; checker checks Lite and Full features at the end (all lenses for risk topics). Tests run after every story.
- Infrastructure faults (missing `psql`/`pg_dump`, unreadable `DATABASE_URL`, a held e2e lock, a failed DB clone) go as one line in `.sdd/problems.md` and that path stops; the orchestrator shows the file at session start.
- explorer and checker write full reports to `.sdd/reports/` (gitignored) and reply with the verdict and the path; the orchestrator forwards the path and reads reports only when it acts on them, at gates and at loop caps.
- State lives on disk: `node scripts/spec-check.mjs next [<feature>]` returns the next step; `node scripts/spec-check.mjs <feature> [--tests [--story USn]]` runs the checks. Tests cite `<feature>/REQ-n`.
- Spec versions are `MAJOR.MINOR`; wording fixes change nothing and go straight in as `docs(spec):` commits. Metrics in `specs/_metrics.md`; `node scripts/session-usage.mjs [--latest n]` sums tokens and delegations from session transcripts, and `specs/_eval/replay.md` compares workflow versions on replayed tasks.
- Branches `feature/`, `fix/`, `chore/`, `refactor/`; commits cite `US# T### REQ-#`.

### Test tiers

| Tier | Command | Where and when |
|---|---|---|
| Type-check | `npx tsc --noEmit` | local, always |
| Unit | `npm run test:unit` | local, always |
| Lint | `npm run lint` (or `npm run check` = type-check + lint + unit) | local, always |
| E2E smoke + feature | `npm run test:e2e:smoke` / `npm run test:e2e:tag -- @<feature>` | local, while iterating and in review |
| E2E full | `npm run test:e2e` (3 workers, one `next dev` each) | local, once per feature before the final check |

E2E rules: respect the e2e lock for local runs; `@quarantine` tests are excluded everywhere; tests write screenshots only to `test-results/`; `docs/screenshots/` is updated only by its own command. Never run `next build` in place.