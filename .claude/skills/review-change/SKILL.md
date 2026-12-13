---
name: review-change
description: How to check finished work in this project against its requirements - run the checks, trace requirements to tests, apply the lenses the diff calls for, and write a PASS/FAIL report. Use for the completion check of a change, story or feature.
---

# Review a change

A PASS here is what the final gate relies on, so it is based on what you ran and read, not on what the implementer reported.

## Inputs

The scope (a change, a story or a feature), the diff range or branch, the requirement document paths, the lenses to apply, and the report path.

## Steps

1. Read `CONSTITUTION.md`, the in-scope requirements, and the whole diff with the code around it. Read `docs/architecture.md` when the diff touches storage, domain logic, API routes or auth.
2. Run the checks yourself:
   - `npm run check` (types, lint, unit tests)
   - e2e `@smoke` plus `@<feature>`, respecting the e2e lock in `CLAUDE.md`
   - for a feature or Full scope: `node scripts/spec-check.mjs <feature> --tests` (every requirement cited by a test)
3. Apply the lenses the diff touches:
   - **correctness:** each requirement against its criteria and the test that proves it; edge cases; error handling
   - **ui-a11y:** follow the `ui-review` skill (and `better-accessibility` if installed)
   - **performance:** extra queries or loads, re-renders, work in hot paths; animation via `animation-performance` if installed
   - **security-privacy:** auth and session checks, input validation, personal data, secrets
   - **data-integrity:** the storage hard rules in `CLAUDE.md`, migrations, transactions
4. Skip what a linter or formatter catches.

## Report

Write it to the given path (default `.sdd/reports/<feature>/checker-<scope>-r<n>.md`), so whoever fixes it reads it directly:

```
Scope: <change | USn | feature>   Lenses: <list>
Tests: check PASS | e2e smoke+feature 14 passed | trace PASS
| REQ | MET / PARTIAL / MISSING | file:line, test name |
Constitution: OK | VIOLATION (principle, where)
Findings: HIGH/MEDIUM only, each with lens and file:line
VERDICT: PASS | FAIL
Fix list (FAIL only): concrete steps
```

PASS = checks pass, every in-scope requirement MET, no HIGH finding, trace passes and no constitution violation. Counts and failing test names, never logs.

Reply in 4 lines: verdict and scope, test counts and finding counts, the report path, the top issue.
