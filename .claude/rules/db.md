---
paths:
  - "packages/db/**"
---

# Database package (`packages/db`)

## Database sources

Postgres in every environment; only the driver changes. `DATABASE_URL` (shell or root
`.env`) picks it, with optional `DATABASE_USERNAME` / `DATABASE_PASSWORD`.
`src/database-url.ts` (`resolveDatabaseUrl`, tested in `test/database-url.test.ts`) is
the only place that interprets them; `createDb()`, `drizzle.config.ts` and `scripts/`
all call it with the env object, and any new entry point must too:

| `DATABASE_URL`                  | Driver                        | Use                   |
| ------------------------------- | ----------------------------- | --------------------- |
| unset or empty                  | PGlite, `packages/db/pgdata/` | local development     |
| `file://<folder>`               | PGlite on disk in that folder | local, other location |
| `memory://`                     | PGlite in memory              | tests                 |
| `postgres://…`/`postgresql://…` | node-postgres (`pg.Pool`)     | staging/production    |

PGlite is real Postgres compiled to WASM, running inside the Node process: no server to
install, and the same SQL, migrations and constraint behavior as production. Query code
uses `Db` (`PgDatabase` over either driver) and must not depend on which driver is live;
`createDb()` hides the driver-specific migrator and close.

Any other form is an error. `file://` is our own marker for a PGlite folder, stripped
before use; a relative folder resolves from the repo root (where `.env` lives), whatever
the process cwd. `.env.example` sets `file://./packages/db/pgdata`, the same as the
unset default. `DATABASE_USERNAME` / `DATABASE_PASSWORD` are percent-encoded into
`postgres://` URLs only (ignored for PGlite); credentials in both the URL and the
variables, or a password without a username, are errors. `database-url.ts` imports nothing relative and takes the repo root
as an argument, because drizzle-kit's config loader has no `import.meta.url`; scripts
import it as `../src/database-url.ts`, like every relative import in the repo.
A PGlite directory can only be open in one process at a time: stop the app before
running `db:migrate`/`db:studio` on the same `pgdata/`.

## Workflow for a schema change

1. Edit `src/schema.ts`.
2. Add/adjust inferred types in `src/types.ts` (`typeof table.$inferSelect` for reads,
   `$inferInsert` for writes). Don't hand-write model types that duplicate the schema.
3. `npm run db:generate -- --name <what_changed>`, review the SQL in `drizzle/`.
4. `npm run db:migrate`, then `npm run build`.

Never edit a migration that has been applied anywhere; generate a new one.
`drizzle/` holds the generated SQL migrations and meta snapshots: they are committed,
not build output.

## Stack notes (checked 2026-12-04)

- `drizzle-orm` 0.45 (stable), drivers `drizzle-orm/pglite` and
  `drizzle-orm/node-postgres`; `drizzle-kit` 0.31 with `dialect: "postgresql"`
  (plus `driver: "pglite"` for local directories).
- Why not SQLite locally + Postgres in production: a Drizzle schema is tied to one
  dialect (`sqliteTable` vs `pgTable`) and each dialect needs its own migrations, so
  that means two schemas and environment-only bugs. Decided 2026-12-04: Postgres
  everywhere, PGlite locally.
- To test the node-postgres path without a Postgres install, `@electric-sql/pglite-socket`
  serves a PGlite database over the Postgres wire protocol (not a dependency here).
