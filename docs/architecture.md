# Architecture

How Nutritional Manager is built. Moved out of `CLAUDE.md` so it is read only when needed: before changing storage, domain logic, API routes, auth, PDF parsing, the assistant or UI layout. The rules that must always hold are in `CLAUDE.md` under "Hard rules".

**Domain over an in-memory "AppDb".** The app originally stored everything in `data/db.json`. Domain logic in `src/lib/domain/` still computes over that shape (`AppDb` in `src/lib/types.ts`: one array per collection), mutating arrays in place. Postgres is adapted to it by `src/lib/storage/store.ts`:

- `loadDb(user, collections)` loads only the listed collections, scoped to the user (via `ownedBy`, which walks parent relations for child tables), ordered by `seq`. In development the returned object is a Proxy that **throws if code touches a collection that wasn't loaded** — if you add a domain read, add the collection to the loader.
- `src/lib/domain/queries.ts` `needs` maps each query to its collections; pages and GET routes call `loadFor(user, "dashboard", "cart", ...)`.
- Writes persist only what changed: `mark(db, collections)` records array lengths before a mutation, then `insertAppended(tx, db, marks)` inserts the appended rows in parent-before-child `insertOrder`. Updates to existing rows are written explicitly with Prisma in the route.
- `toRow`/`toRecord` convert between JSON records and Prisma rows: keys the model lacks go into an `extra` JSON column, `dailyLogs.date` is a `YYYY-MM-DD` string in records.

Typical mutating route (`src/app/api/**/route.ts`): `requireSession()` → zod-parse body with a schema from `src/lib/validation/schemas.ts` → `loadFor` → `mark` → domain mutation → `prisma.$transaction(tx => insertAppended(tx, db, marks))` → `json(...)` / `badRequest(error)` from `src/lib/http/respond.ts`.

**Storage invariants and breakpoints** are hard rules: see "Hard rules" in `CLAUDE.md`.

**Auth** is a local demo: `nm_session` cookie → `sessions` table (`src/lib/http/auth.ts`). Login has no password and signs into the first user. Server Components use `getPageSession()` (`src/lib/server/session.ts`), which redirects to `/login`. `src/middleware.ts` rewrites `/` to the public landing (`/inicio`) for signed-out visitors and redirects legacy `/?view=` links.

**PDF parsing** (`src/lib/domain/pdf-plan.ts`, `extractPlanFromPdf`) is tuned to one nutritionist's two-column layout: meal name and time ("Entre 7 a 8 am") on the left, "OPCION n:" + uppercase dish title + ingredient lines on the right; "Acompañar tus X con…" lines become per-meal `add_ons`; the "MIS EQUIVALENTES" table becomes `meal.equivalents`; kcal/macros/water go to `nutrition_summary`. Upload goes through a review wizard before saving and writes a PDF copy to `data/private-pdfs`. Dry-run a new PDF with `npx tsx` against `extractPlanFromPdf` before changing the parser.

**Assistant** (`src/lib/domain/chat.ts`, `/api/rag/chat`) is rule-based keyword matching over the user's own plan/recipes/cart — no external AI calls.

**UI**: route group `src/app/(dashboard)` holds the signed-in pages inside `AppShell` (top bar + icon sidebar from `src/components/nutrio/`, which also holds the redesigned dashboard, its `--nt-*` tokens in `tokens.css` and the Urbanist font; see `specs/alt-dashboard/`); feature components live in `src/components/<feature>/` with a plain CSS file per feature, alongside Tailwind v4 and shadcn primitives in `src/components/ui`. Don't name CSS classes after Tailwind utilities (e.g. `.ring`): Tailwind v4 generates the utility for any matching class name in source. Recipe list ↔ detail navigation uses React `<ViewTransition>` (`experimental.viewTransition` in `next.config.mjs`).
