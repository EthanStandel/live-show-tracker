import { fileURLToPath } from "node:url";
import { PGlite } from "@electric-sql/pglite";
import type { PgDatabase, PgQueryResultHKT } from "drizzle-orm/pg-core";
import { drizzle as drizzlePglite } from "drizzle-orm/pglite";
import { migrate as migratePglite } from "drizzle-orm/pglite/migrator";
import { drizzle as drizzleNodePg } from "drizzle-orm/node-postgres";
import { migrate as migrateNodePg } from "drizzle-orm/node-postgres/migrator";
import pg from "pg";
import { type DatabaseEnv, resolveDatabaseUrl } from "./database-url.ts";
import * as schema from "./schema.ts";

/** Repo root (this file is packages/db/{src,dist}/client): relative paths resolve from here. */
const REPO_ROOT = fileURLToPath(new URL("../../../", import.meta.url));

const MIGRATIONS_FOLDER = fileURLToPath(new URL("../drizzle", import.meta.url));

/** Credentials for a `postgres://` URL, kept out of the URL itself. Ignored for PGlite. */
export type DatabaseOptions = {
  username?: string;
  password?: string;
};

/** The Drizzle client. Query code only ever sees this, whichever driver is live. */
export type DatabaseClient = PgDatabase<PgQueryResultHKT, typeof schema>;

export type Database = {
  client: DatabaseClient;
  close: () => Promise<void>;
  /** Apply the migrations in ./drizzle that this database has not had yet. */
  migrate: () => Promise<void>;
};

/**
 * Open the database that `DATABASE_URL`, `DATABASE_USERNAME` and `DATABASE_PASSWORD`
 * in `process.env` name (unset `DATABASE_URL` means the local default). Reads
 * `process.env` only: the entry point loads the root `.env` into it first, with
 * `process.loadEnvFile`.
 */
export function createDatabaseConnection(): Database;
/**
 * Open a database. `url` takes the same forms as `DATABASE_URL` (see database-url.ts):
 * - `file://<folder>`: PGlite on disk; a relative folder starts at the repo root.
 * - `memory://`: PGlite in memory (tests).
 * - `postgres://…` / `postgresql://…`: a Postgres server, via node-postgres.
 * - `""`: the local default, `file://./packages/db/pgdata`.
 *
 * `options.username` / `options.password` are percent-encoded into a `postgres://` URL.
 */
export function createDatabaseConnection(
  url: string,
  options?: DatabaseOptions,
): Database;
export function createDatabaseConnection(
  url?: string,
  options: DatabaseOptions = {},
): Database {
  const env: DatabaseEnv =
    url === undefined
      ? {
          DATABASE_URL: process.env.DATABASE_URL,
          DATABASE_USERNAME: process.env.DATABASE_USERNAME,
          DATABASE_PASSWORD: process.env.DATABASE_PASSWORD,
        }
      : {
          DATABASE_URL: url,
          DATABASE_USERNAME: options.username,
          DATABASE_PASSWORD: options.password,
        };
  const target = resolveDatabaseUrl(env, REPO_ROOT);

  if (target.kind === "postgres") {
    const pool = new pg.Pool({ connectionString: target.url });
    const client = drizzleNodePg(pool, { schema });
    return {
      client,
      close: () => pool.end(),
      migrate: () =>
        migrateNodePg(client, { migrationsFolder: MIGRATIONS_FOLDER }),
    };
  }

  const pglite = new PGlite(target.kind === "memory" ? target.url : target.dir);
  const client = drizzlePglite(pglite, { schema });
  return {
    client,
    close: () => pglite.close(),
    migrate: () =>
      migratePglite(client, { migrationsFolder: MIGRATIONS_FOLDER }),
  };
}
