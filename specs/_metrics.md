# Feature metrics

One row per feature when it reaches `implemented` (the orchestrator appends it). The bug fix route adds 1 to
"Defects after merge" when a root cause lies in an implemented feature.

- **Elapsed h:** active hours from `node scripts/session-usage.mjs --since <first commit date>` (gaps over 15 min left out); rows before 2026-12-13 used first to last commit.
- **Tokens:** input / output from `node scripts/session-usage.mjs` over the feature's sessions (input includes cache reads); a partial count says what it covers.
- **Verify / Review rounds:** loop rounds counted in the session.

| Feature | Lane | REQs | Implemented | Elapsed h | Tokens | Verify rounds | Review rounds | Defects after merge |
|---|---|---|---|---|---|---|---|---|
| metric-dials-goal | full | 13 | 2026-11-23 | 1.5 | | 0 | 1 | 0 |
| metric-dials-peso | full | 27 | 2026-12-13 | 480 | 23.4M / 108k (US2 and close only, 2026-12-13 session) | 2 | 2 | 0 |
| profile | full | 23 | 2026-12-25 | 3.8 (includes the merge session) | 48.3M / 436k (sessions since 2026-12-15) | 2 | 2 | 0 |
