---
name: investigate
description: How to find a root cause or check code against its spec (drift) in this project, read-only, and report it. Use for bug diagnosis, exploration questions, flaky tests and spec-vs-code comparisons.
---

# Investigate

The goal is an answer someone can act on: where, why, and how sure you are. Nothing changes during an investigation; the fix is a separate decision.

## Diagnose

Reproduce the behavior if you can, trace it to the responsible code, and rule out the alternatives. Read `docs/architecture.md` first when the question touches storage, domain logic, API routes or auth.

- A cause in test data or the time of day (a flaky e2e) is a test-infrastructure problem, not an app bug: say so.
- A CI failure: start from `gh run view <id> --log-failed` and compare with a local run of the same tests.

## Drift

Run `node scripts/spec-check.mjs <feature> --tests`, then decide for each requirement whether the code does what the spec or `feature.md` says. List behavior the code has that no requirement describes, when it matters.

## Report

Write it to the given path (default `.sdd/reports/<feature-or-topic>/explorer-<mode>-r<n>.md`):

```
MODE: diagnose | drift
Summary: 2-3 lines
Root cause: what, where (file:line), why
Drift: | REQ | IMPLEMENTED / DIVERGES / MISSING / UNCLEAR | file:line |
Evidence: commands run, key output in one line each
Confidence: HIGH / MEDIUM / LOW (what would raise it)
Size and risk: one step or more; any risk topic touched
Options: 1. ... (suggested lane)
```

When you are the one who will report to the user (not an explorer writing for the orchestrator) and the cause wasn't obvious, also write `specs/bugs/<name>.md` from `specs/_templates/bug.md` with status `diagnosed`: a diagnosis that lives only in a chat is redone by the next session.

If confidence stays LOW after a reasonable search, stop and say what you checked; a stronger model can take it from there.

Reply in 5 lines: mode and confidence, the answer, size and risk, suggested lane, the report path.
