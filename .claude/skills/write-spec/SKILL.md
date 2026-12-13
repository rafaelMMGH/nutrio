---
name: write-spec
description: How to write and check requirement documents in this project - a Lite feature.md or a Full spec.md with decisions.md. Use when writing, changing or judging requirements, user stories or acceptance criteria.
---

# Write a spec

Requirements say **what** the user can observe, never **how** it is built. Why: the plan can change without reopening the spec, and tests can be written from the spec alone.

## Where it goes

- **Lite:** `specs/<feature>/feature.md` from `specs/_templates/feature.md`. Copy the user's request verbatim into the Request log (L1); later changes append L2, L3. Why: the user's own words are the reference when an interpretation is disputed.
- **Full:** `specs/<feature>/spec.md` and `decisions.md` from their templates.

## Shape

- User stories tagged P1/P2/P3 (`### US1 (P1)`); P1 is the smallest slice worth shipping alone.
- Each requirement `- **REQ-n:**` with Given/When/Then and a measurable outcome. "Fast", "nice" or "intuitive" need a number or a definition.
- Cover empty, loading and error states and the edge cases a user would obviously hit.
- Decisions from grilling go to Decisions (Lite) or `decisions.md` (Full), one line each: decision, reason. A formula, schema, component or library is a decision, not a requirement.
- Gaps go under Open questions rather than being guessed.

## Limits

Lite: at most 15 requirements, about 150 lines. Full: at most 30. Over the limit, propose a split into features instead of writing it. Why: past these sizes, review quality drops and the work hides two features.

## Changing a spec

Versions are `MAJOR.MINOR`. MAJOR: a requirement removed or its behavior changed after implementation started. MINOR: one added or a criterion tightened. Wording fixes change nothing. Keep IDs stable; never renumber, mark removed ones `REMOVED`.

## Done when

`node scripts/spec-check.mjs <feature>` (Full: `--spec-only` before the plan exists) reports 0 errors, and each requirement passes the judgment checks below.

## Judging a spec (when asked to check one)

The script covers counts, references and format. Judge only what it can't:

- **Faithful:** says what the user asked (compare with the Request log or the grilling notes).
- **Testable:** every outcome observable and measurable.
- **Complete:** the states and edge cases above.
- **Consistent:** no contradictions with other requirements, decisions or `CONSTITUTION.md` (a constitution conflict is always HIGH).
- **No how:** implementation detail in a requirement is HIGH, fix "move to Decisions".
- Full plans: the approach covers every story's criteria, test tasks come before code tasks, and Approvals lists every dependency, migration or env change the plan implies.
