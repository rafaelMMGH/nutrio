# Replay eval: workflow version A vs B

Replays the same past tasks under two workflow versions and compares cost and result, so a workflow change is judged on this project's own work instead of on someone else's benchmark. One run takes about a day of usage; run it before keeping or reverting a workflow change.

**Versions compared:** A = <v3.1> (commit `<sha>`) · B = <v3.3> (commit `<sha>`)   **Date:** YYYY-MM-DD

`scripts/session-usage.mjs` exists only from v3.3 on, so every run takes it from B's commit (step 2 below).

## 1. Pick 3 tasks

Pick finished work whose result you trust and whose tests exist, one of each kind:

| Kind | Task | Start commit (before) | Reference commit (after) | Prompt (copied from the Request log L1 or the original message) |
|---|---|---|---|---|
| Inline bug | | | | |
| Lite feature | | | | |
| Full story | | | | |

## 2. Run each task under each version

For each task and each version, in this order, one run at a time (the e2e suite uses ports 3200+ and the e2e lock, so two runs can't overlap):

1. `git worktree add ../nm-replay <start commit>` and, inside it, symlink `node_modules` and copy `.env.local` (your own copy; it stays out of Git).
2. Put the version's workflow files in place from the commit where you committed that version: `git checkout <version commit> -- .claude CLAUDE.md CONSTITUTION.md scripts/spec-check.mjs specs/_templates`, then `git checkout <B commit> -- scripts/session-usage.mjs`. (The task's start commit is usually older than both versions, so installing on top of it would fail.)
3. Open `claude` in the worktree, paste the prompt exactly, and answer gates and questions the same way for both versions (write your answers here the first time, then reuse them).
4. When it reaches the final gate (or finishes Inline), run `node scripts/session-usage.mjs` in the worktree and record the numbers below.
5. Check the result against the reference: `npm run check`, the tests from the reference commit (`git checkout <reference commit> -- tests/`), and `node scripts/spec-check.mjs <feature> --tests` for Lite and Full.
6. `git worktree remove ../nm-replay --force` and start the next run.

Answers given at gates and questions (reuse them in every run):

- 

## 3. Results

Input counts cache reads; compare output and turns too, because cache reads are cheaper than fresh input.

| Task | Version | Input tokens | Output tokens | Turns | Delegations | Check rounds | Reference tests pass | Notes |
|---|---|---|---|---|---|---|---|---|
| Inline bug | A | | | | | | | |
| Inline bug | B | | | | | | | |
| Lite feature | A | | | | | | | |
| Lite feature | B | | | | | | | |
| Full story | A | | | | | | | |
| Full story | B | | | | | | | |

## 4. Verdict

B is kept if it passes at least as many reference tests as A and costs less, or costs about the same and passes more. Anything else: revert the part that cost more and rerun that task only.

- 
