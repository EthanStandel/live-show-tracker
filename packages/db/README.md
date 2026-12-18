# `@live-show-tracker/db`

The database package: the Drizzle schema for PostgreSQL, the inferred model types, the
migrations and `createDatabaseConnection()`. Every other workspace reads and writes
data through it.

## Database sources

Postgres in every environment; only the driver changes. `DATABASE_URL` (shell or root
`.env`) picks it, with optional `DATABASE_USERNAME` / `DATABASE_PASSWORD`.
`src/database-url.ts` (`resolveDatabaseUrl`, tested in `test/database-url.test.ts`) is
the only place that interprets them; `createDatabaseConnection(url, options)` (which
passes its arguments in env form), `drizzle.config.ts` and `scripts/` all call it, and
any new entry point must too. Code outside the package calls
`createDatabaseConnection()` with no arguments to use the three variables from
`process.env`, after its entry point loads the root `.env` (`process.loadEnvFile`; the
package never loads it itself), or passes a URL and options to ignore the environment
(tests use `"memory://"`; covered in `test/client.test.ts`):

| `DATABASE_URL`                  | Driver                        | Use                   |
| ------------------------------- | ----------------------------- | --------------------- |
| unset or empty                  | PGlite, `packages/db/pgdata/` | local development     |
| `file://<folder>`               | PGlite on disk in that folder | local, other location |
| `memory://`                     | PGlite in memory              | tests                 |
| `postgres://…`/`postgresql://…` | node-postgres (`pg.Pool`)     | staging/production    |

PGlite is real Postgres compiled to WASM, running inside the Node process: no server to
install, and the same SQL, migrations and constraint behavior as production. Query code
uses `DatabaseClient` (`PgDatabase` over either driver) and must not depend on which
driver is live; `createDatabaseConnection()` hides the driver-specific migrator and
close.

Any other form is an error. `file://` is our own marker for a PGlite folder, stripped
before use; a relative folder resolves from the repo root (where `.env` lives), whatever
the process cwd. `.env.example` sets `file://./packages/db/pgdata`, the same as the
unset default. `DATABASE_USERNAME` / `DATABASE_PASSWORD` are percent-encoded into
`postgres://` URLs only (ignored for PGlite); credentials in both the URL and the
variables, or a password without a username, are errors. `database-url.ts` imports
nothing relative and takes the repo root as an argument, because drizzle-kit's config
loader has no `import.meta.url`; scripts import it as `../src/database-url.ts`, like
every relative import in the repo.

A PGlite directory can only be open in one process at a time: stop the app before
running `db:migrate`/`db:studio` on the same `pgdata/`.

## Schema rules

- Every table, join tables included, has an `id` identity key. Join tables (`acts`,
  `artist_genres`, `show_audience`) are declared explicitly, each unique on its pair.
- Venues, artists, genres and shows are shared by all users; a user's record is their
  `show_audience` rows.
- The database enforces structure, not input: keys, uniqueness, lowercase genre names
  (`check`). Other validation belongs to the API.
- Deletes: a user or show takes its join rows with it (`cascade`); a venue, artist or
  genre still referenced is refused (`restrict`, Postgres error 23001).
- Times are `timestamp with time zone`, read as `Date`.
- Every table has a required `created_at` (`createdAt()` in `columns.ts`), set by the
  database on insert; `migrations.test.ts` fails for a table without it.
- Index foreign keys the API looks up in reverse; Postgres doesn't do it automatically.

## Auth tables

- The `oauth_*` tables (clients, authorization requests, grants, codes, access and
  refresh tokens) belong to the auth service, `services/auth`: only it writes them.
  Its tokens, codes, client secrets and request handles are stored as SHA-256 hashes,
  never in plain text.
- Every foreign key on them cascades: deleting a user or an OAuth client deletes its
  auth rows (tested in `test/constraints.test.ts`).
- The auth service's cleanup reads their `created_at`.

## Workflow for a schema change

1. Edit the table's file in `src/schema/` (one file per table; a join table's file
   imports the tables it points at, never the reverse). A new table gets its own file,
   re-exported from `src/schema.ts`: that barrel sits beside the folder, rather than
   being `schema/index.ts`, so imports stay `./schema.ts`, and it is what drizzle-kit,
   the client and the entry point load. Add `relations()` for any new foreign key in
   `src/schema/relations.ts`, so `client.query` can nest it and Drizzle Studio shows
   it.
2. Add/adjust inferred types in `src/models.ts` (`typeof table.$inferSelect` for reads,
   `$inferInsert` for writes). Don't hand-write model types that duplicate the schema.
   It holds types only and compiles to `dist/models.d.ts`.
3. `npm run db:generate -- --name <what_changed>`, review the SQL in `drizzle/`.
4. `npm run db:migrate`, then `npm run build`.

Never edit a migration that has been applied anywhere; generate a new one.
`drizzle/` holds the generated SQL migrations and meta snapshots: they are committed,
not build output.

## Tests

Vitest in `test/`, on `memory://` databases. Test what we decided, not what Postgres or
Drizzle already guarantee: `migrations.test.ts` checks every table's structure against
`schema.ts` in one schema-derived test, so a new table is covered without new tests;
write others only for our own expressions (the lowercase-genre check), `ON DELETE`
behavior and `relations()` wiring.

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
