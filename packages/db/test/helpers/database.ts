import { getTableName, is, sql, type SQL } from "drizzle-orm";
import { PgTable } from "drizzle-orm/pg-core";
import { expect } from "vitest";
import {
  createDatabaseConnection,
  type Database,
  type DatabaseClient,
} from "../../src/index.ts";
import * as schema from "../../src/schema.ts";

/** Every table in the schema, found from its exports so a new table is never missed. */
export const tables = (Object.values(schema) as unknown[]).filter(
  (value): value is PgTable => is(value, PgTable),
);

/** A fresh in-memory database with every migration applied. Close it in `afterAll`. */
export async function openTestDatabase(): Promise<Database> {
  const database = createDatabaseConnection("memory://");
  await database.migrate();
  return database;
}

/** Delete every row and restart every id sequence. */
export async function emptyTables(client: DatabaseClient): Promise<void> {
  const names = sql.join(
    tables.map((table) => sql.identifier(getTableName(table))),
    sql`, `,
  );
  await client.execute(sql`truncate ${names} restart identity cascade`);
}

/** Run raw SQL and return its rows (the shape is the same over both drivers). */
export async function selectRows<Row>(
  client: DatabaseClient,
  query: SQL,
): Promise<Row[]> {
  const result = (await client.execute(query)) as { rows: Row[] };
  return result.rows;
}

/** Postgres error codes the tests expect (https://www.postgresql.org/docs/current/errcodes-appendix.html). */
export const PgError = {
  uniqueViolation: "23505",
  /** A delete refused by `ON DELETE RESTRICT`. */
  restrictViolation: "23001",
  checkViolation: "23514",
} as const;

/**
 * Await a query and assert that Postgres rejected it with `code`. Drizzle wraps driver
 * errors, so the code is looked for along the `cause` chain.
 */
export async function expectPgError(
  query: PromiseLike<unknown>,
  code: (typeof PgError)[keyof typeof PgError],
): Promise<void> {
  let error: unknown;
  try {
    await query;
  } catch (caught) {
    error = caught;
  }
  expect(error, "expected the query to fail").toBeDefined();
  expect(postgresCode(error)).toBe(code);
}

function postgresCode(error: unknown): string | undefined {
  for (let current = error; current instanceof Error; current = current.cause) {
    if ("code" in current && typeof current.code === "string") {
      return current.code;
    }
  }
  return undefined;
}
