---
name: plan-work
description: How to turn approved requirements into an approach and an ordered task list in this project (the Approach and Tasks of a Lite feature.md, or a Full plan.md and tasks.md). Use when designing an implementation or writing tasks.
---

# Plan the work

The plan exists so a fresh context can implement a story without re-deciding the design. Keep it to what that context needs.

## Before writing

Read the requirements and decisions, `CONSTITUTION.md`, and `docs/architecture.md` when the work touches storage, domain logic, API routes, auth, PDF parsing, the assistant or UI layout. Explore the code the work will touch. Apply `lean-change`: reuse what exists before designing anything new.

For a UI library choice, read `.claude/skills/pick-ui-library/SKILL.md` as a file (it is user-only); a new library is a dependency and goes under Approvals.

## Where it goes

- **Lite:** the `## Approach` (design, files touched, how each story is tested; about 20 lines), `## Approvals` and `## Tasks` sections of `feature.md`. Leave the Request log, Specs and Decisions alone.
- **Full:** `plan.md` and `tasks.md` from their templates. Detail only the story about to be built; the others stay one outline line with their REQ IDs (`- US2 (P2) outline: REQ-4, REQ-5`). Why: later stories are planned with what the earlier ones taught.

## Tasks

- Format: `- [ ] T012 [P] [US1] Description, cites REQ-3 (path/to/file)`. Setup and shared tasks use `[setup]` or `[found]`.
- A requirement's test task comes before its code task. Why: `CONSTITUTION.md` requires a test that fails first.
- Tests cite `<feature>/REQ-n` in the title or a comment, so `spec-check --tests` can trace them.
- Tag e2e tests `@smoke` (the core path, a handful) or `@<feature>`. Prefer unit tests; e2e only for what a unit test can't prove.
- `[P]` only for tasks in the same phase that touch different files (`spec-check` verifies it).
- Split a story whose tasks would change more code than one context can hold and review comfortably.

## Approvals

List every new or upgraded dependency, migration, env or CI change, each with a one-line reason; "none" only if there is nothing. Why: the user's yes at the gate pre-approves exactly this list.

## Done when

`node scripts/spec-check.mjs <feature>` reports 0 errors, and the report back names the paths written, the Approvals list, the main risks, and a `Lean:` line saying what the approach deliberately leaves out.
