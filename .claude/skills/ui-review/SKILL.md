---
name: ui-review
description: Change-scoped review of UI diffs - states, accessibility, motion, layout, contrast and copy - against this project's rules. Use when reviewing a diff that touches components, pages, CSS or UI copy (the checker's ui-a11y lens, or the orchestrator's own reread of a UI diff).
---

# UI review

Method adapted from [jakubkrehel/skills](https://github.com/jakubkrehel/skills) (`interface-review`, MIT, Copyright (c) 2026 Jakub Krehel). Optional scripts from [codeswithroh/tastemaker](https://github.com/codeswithroh/tastemaker) (MIT), in `scripts/ui-checks/`.

## Scope: the change, not the codebase

1. Read the whole diff, removed lines included. A removed `aria-*`, focus style, `prefers-reduced-motion` block or empty state is a finding.
2. Expand to consumers: for each changed component, open at most 5 files that render it. Say how many you skipped.
3. Classify every finding:
   - **Introduced**: new in this diff.
   - **Regression**: this diff broke something that worked.
   - **Pre-existing**: already there. List at most 3, as LOW; they never fail a review.

## Checklist

- **States**: empty, loading, error and long-content for every new view or list.
- **Layout**: compact layout up to 937px, `@media (max-width: 937px)` and `(min-width: 938px)`; no 760, 767 or 768. Check 360px and 938px widths. Full-height sections use `100dvh`.
- **Copy**: Spanish (Mexico), consistent with nearby screens; no placeholder or English text in shipped UI.
- **Accessibility**: follow the `better-accessibility` skill if installed (load it with the Skill tool). At minimum: names and labels, keyboard order and visible focus, `forced-colors` support, and contrast at the ratio the spec sets (WCAG AA otherwise: 4.5:1 text, 3:1 large text and UI parts).
- **Motion**: `prefers-reduced-motion` respected. For a diff with animation, read `.claude/skills/review-animations/SKILL.md` as a file and apply it; that skill is user-only, so don't invoke it.
- **Performance of motion** (only when the lens is performance): load the `animation-performance` skill if installed.

## Optional scripts

Run them on the changed files only, and treat the output as leads to check, not verdicts:

```bash
python3 scripts/ui-checks/anti_slop_scan.py <changed files> --fail-on none --max-findings 20
python3 scripts/ui-checks/check_contrast.py '<fg hex>' '<bg hex>'
```

Known noise: an em dash used as an empty-value glyph is not copy; the landing page gradient text is deliberate.

## Output

Each finding on one line: `SEVERITY Introduced|Regression|Pre-existing  file:line  issue -> fix`. HIGH = blocks a user (keyboard trap, missing label, broken layout at a project breakpoint, unreadable contrast, motion with no reduced-motion path). MEDIUM = degraded but usable. Skip anything a linter catches.
