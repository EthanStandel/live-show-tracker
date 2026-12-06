import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { PGlite } from "@electric-sql/pglite";
import type { PgDatabase, PgQueryResultHKT } from "drizzle-orm/pg-core";
import { drizzle as drizzlePglite } from "drizzle-orm/pglite";
import { migrate as migratePglite } from "drizzle-orm/pglite/migrator";
import { drizzle as drizzleNodePg } from "drizzle-orm/node-postgres";
import { migrate as migrateNodePg } from "drizzle-orm/node-postgres/migrator";
import pg from "pg";
import {
  DEFAULT_PGLITE_PATH,
  resolveDatabaseUrl,
  type DatabaseEnv,
} from "./database-url.ts";
import * as schema from "./schema.ts";

/** Repo root (this file is packages/db/{src,dist}/client): relative paths resolve from here. */
const REPO_ROOT = fileURLToPath(new URL("../../../", import.meta.url));

/** Local default: an embedded PGlite database in packages/db/pgdata. */
export const DEFAULT_PGLITE_DIR = resolve(REPO_ROOT, DEFAULT_PGLITE_PATH);

const MIGRATIONS_FOLDER = fileURLToPath(new URL("../drizzle", import.meta.url));

/** A Drizzle database over either driver. Query code only ever sees this. */
export type Db = PgDatabase<PgQueryResultHKT, typeof schema>;

export interface Database {
  db: Db;
  driver: "node-postgres" | "pglite";
  /** Apply the migrations in ./drizzle that this database has not had yet. */
  migrate(): Promise<void>;
  close(): Promise<void>;
}

/**
 * Open a database from `DATABASE_URL` (plus `DATABASE_USERNAME` / `DATABASE_PASSWORD`),
 * read from `env`: `process.env` by default, or pass values directly, e.g.
 * `createDb({ DATABASE_URL: "memory://" })`. See database-url.ts for the accepted forms;
 * unset means `file://./packages/db/pgdata`.
 */
export function createDb(env: DatabaseEnv = process.env): Database {
  const target = resolveDatabaseUrl(env, REPO_ROOT);
  if (target.kind === "postgres") {
    const pool = new pg.Pool({ connectionString: target.url });
    const db = drizzleNodePg(pool, { schema });
    return {
      db,
      driver: "node-postgres",
      migrate: () => migrateNodePg(db, { migrationsFolder: MIGRATIONS_FOLDER }),
      close: () => pool.end(),
    };
  }
  const client = new PGlite(target.kind === "memory" ? target.url : target.dir);
  const db = drizzlePglite(client, { schema });
  return {
    db,
    driver: "pglite",
    migrate: () => migratePglite(db, { migrationsFolder: MIGRATIONS_FOLDER }),
    close: () => client.close(),
  };
}
