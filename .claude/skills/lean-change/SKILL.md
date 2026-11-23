---
name: lean-change
description: Keeps a code change to the minimum that meets the requirement. Use before writing or planning any production code (features, fixes, refactors) to choose the smallest correct implementation and to report what was deliberately left out.
---

# Lean change

Adapted from [DietrichGebert/ponytail](https://github.com/DietrichGebert/ponytail) (MIT, Copyright (c) 2026 DietrichGebert) for this project's spec-driven workflow.

## The ladder

Before adding code, walk these steps in order and stop at the first one that holds:

1. **Is it needed?** If no requirement or task asks for it, don't build it.
2. **Does it already exist?** Search the codebase for a helper, component, hook or query that does it. Reuse it.
3. **Does the platform do it?** The standard library, the browser, React, Next.js, Prisma or CSS.
4. **Does an installed dependency do it?** Check `package.json`. Adding a dependency is never the lean option here; it needs the user's yes.
5. **Is it one readable line?** Then write the line, not an abstraction.
6. **Otherwise** write the minimum that works and reads clearly. No options, flags, layers or generic helpers for cases nobody asked for.

## Never cut

Lean never means skipping these:

- Validation at trust boundaries (API routes, form input, parsed PDF content)
- Error handling where an error could lose or corrupt data
- Security and auth checks
- Accessibility: labels, focus, keyboard, reduced motion
- The storage hard rules in `CLAUDE.md` (`seq` order, `json` columns, UTC session, soft delete)
- Tests first, as `CONSTITUTION.md` requires. Lean applies to the code under test, not to the tests that prove a requirement.

## Known limits

When you take a shortcut that holds only up to a limit, mark it where it lives:

```ts
// shortcut: <the limit>, <when to upgrade>
// shortcut: linear scan of the user's recipes (<500), move to a DB filter if lists grow
```

## Report

End your report with one line:

```
Lean: skipped <what you didn't build and why>; risks <none | what could bite>
```
