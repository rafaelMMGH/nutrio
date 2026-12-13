# Feature: <Feature name>

**Lane:** lite
**Status:** draft | planned | partial | implemented
**Version:** 1.0 · **Branch:** feature/<feature>

> Lite lane: one document per feature, at most 15 requirements, about 150 lines in all.
> Written by the orchestrator after grilling; Approach and Tasks by the orchestrator or, for a real design choice, deep-worker (skills `write-spec`, `plan-work`).
> Requirements say *what*; implementation constraints go under Decisions.

## Request log

The user's words, verbatim. L1 is never edited; later changes are appended.

- L1 (YYYY-MM-DD): "<the original request, copied exactly>"

## Specs

### US1 (P1): <title>

- **REQ-1:** <observable behavior>
  - Given <context>, when <action>, then <measurable outcome>

### US2 (P2): <title>

- **REQ-2:** ...

### Edge cases

- <case>: <expected behavior> (REQ-x)

## Decisions

One line each: `D1 <decision>: <reason>`. Implementation constraints (a formula, a component, a library) go here, not in Specs.

- D1 ...

## Approach

At most 20 lines: the design, the files touched, and how each story is tested.

## Approvals

Actions that need the user's yes, one line each with a reason: new or upgraded dependencies, migrations, env or CI changes. Write "none" only if there is nothing at all.

- none

## Tasks

Format: `- [ ] T### [P] [US#] Description, cites REQ-n (path/to/file)`. Tests first; tests cite `<feature>/REQ-n`. Units of about 400 changed lines.

- [ ] T001 [US1] Test for REQ-1, cites REQ-1 (tests/unit/...)
- [ ] T002 [US1] Implement REQ-1, cites REQ-1 (src/...)

## Progress

- [ ] US1 (P1)
- [ ] US2 (P2)

## Pre-approved and known issues

- none

## Change log

Only MAJOR and MINOR changes; Git has the rest.

| Version | Date | Change |
|---|---|---|
| 1.0 | YYYY-MM-DD | Initial feature document |
