import { readFileSync } from "node:fs";
import { sql } from "drizzle-orm";
import { getTableConfig } from "drizzle-orm/pg-core";
import { afterAll, beforeAll, describe, expect, test } from "vitest";
import { createDatabaseConnection, type Database } from "../src/index.ts";
import { selectRows, tables } from "./helpers/database.ts";

/** Migrations in drizzle/, in order, as drizzle-kit recorded them. */
const journal = JSON.parse(
  readFileSync(
    new URL("../drizzle/meta/_journal.json", import.meta.url),
    "utf8",
  ),
) as { entries: { tag: string }[] };

// One empty database, migrated once; every test below reads the result.
let database: Database;

beforeAll(async () => {
  database = createDatabaseConnection("memory://");
  await database.migrate();
});

afterAll(() => database.close());

describe("migrating an empty database", () => {
  test("applies every migration in drizzle/, once each", async () => {
    const applied = await selectRows<{ count: number }>(
      database.client,
      sql`select count(*)::int as count from drizzle.__drizzle_migrations`,
    );
    expect(applied[0]?.count).toBe(journal.entries.length);
    expect(journal.entries.length).toBeGreaterThan(1);
  });

  test("creates exactly the tables in schema.ts", async () => {
    const rows = await selectRows<{ table_name: string }>(
      database.client,
      sql`select table_name from information_schema.tables
          where table_schema = 'public' and table_type = 'BASE TABLE'`,
    );
    const expected = tables.map((table) => getTableConfig(table).name);
    expect(rows.map((row) => row.table_name).sort()).toEqual(expected.sort());
  });

  // Our rule, not Drizzle's: every table records when each row was inserted, through
  // createdAt() in columns.ts (BACKLOG-002).
  test("gives every table a required created_at that defaults to now()", async () => {
    const rows = await selectRows<{
      table_name: string;
      is_nullable: "YES" | "NO";
      column_default: string | null;
    }>(
      database.client,
      sql`select table_name, is_nullable, column_default
          from information_schema.columns
          where table_schema = 'public' and column_name = 'created_at'`,
    );
    const createdAtByTable = Object.fromEntries(
      rows.map((row) => [
        row.table_name,
        { nullable: row.is_nullable === "YES", default: row.column_default },
      ]),
    );
    expect(createdAtByTable).toEqual(
      Object.fromEntries(
        tables.map((table) => [
          getTableConfig(table).name,
          { nullable: false, default: "now()" },
        ]),
      ),
    );
  });

  test.each(tables.map((table) => [getTableConfig(table).name, table]))(
    "%s matches the schema: columns, nullability, constraints, indexes",
    async (name, table) => {
      const config = getTableConfig(table);

      // Column names and nullability: { door_time: "nullable", show_time: "required" }.
      const columns = await selectRows<{
        column_name: string;
        is_nullable: "YES" | "NO";
      }>(
        database.client,
        sql`select column_name, is_nullable from information_schema.columns
            where table_schema = 'public' and table_name = ${name}`,
      );
      expect(
        Object.fromEntries(
          columns.map((row) => [
            row.column_name,
            row.is_nullable === "YES" ? "nullable" : "required",
          ]),
        ),
      ).toEqual(
        Object.fromEntries(
          config.columns.map((column) => [
            column.name,
            column.notNull ? "required" : "nullable",
          ]),
        ),
      );

      const expectedConstraints = [
        ...config.foreignKeys.map((foreignKey) => foreignKey.getName()),
        ...config.uniqueConstraints.map((unique) => unique.getName()),
        ...config.columns
          .filter((column) => column.isUnique)
          .map((column) => column.uniqueName),
        ...config.checks.map((check) => check.name),
      ];
      const constraints = await selectRows<{ constraint_name: string }>(
        database.client,
        sql`select constraint_name from information_schema.table_constraints
            where table_schema = 'public' and table_name = ${name}`,
      );
      expect(constraints.map((row) => row.constraint_name)).toEqual(
        expect.arrayContaining(expectedConstraints),
      );

      const indexes = await selectRows<{ indexname: string }>(
        database.client,
        sql`select indexname from pg_indexes
            where schemaname = 'public' and tablename = ${name}`,
      );
      expect(indexes.map((row) => row.indexname)).toEqual(
        expect.arrayContaining(
          config.indexes.map((index) => index.config.name),
        ),
      );
    },
  );
});
