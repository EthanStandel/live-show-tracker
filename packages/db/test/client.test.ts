import { mkdtempSync, readdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { sql } from "drizzle-orm";
import { afterEach, describe, expect, test, vi } from "vitest";
import { createDatabaseConnection } from "../src/index.ts";
import { selectRows } from "./helpers/database.ts";

/** Set the three database variables for one test; anything left out is unset. */
function stubDatabaseEnv(env: {
  DATABASE_URL?: string;
  DATABASE_USERNAME?: string;
  DATABASE_PASSWORD?: string;
}): void {
  for (const name of [
    "DATABASE_URL",
    "DATABASE_USERNAME",
    "DATABASE_PASSWORD",
  ] as const) {
    vi.stubEnv(name, env[name]);
  }
}

afterEach(() => {
  vi.unstubAllEnvs();
});

describe("createDatabaseConnection() with no arguments", () => {
  test("opens the database DATABASE_URL names", async () => {
    const dir = mkdtempSync(join(tmpdir(), "db-client-test-"));
    try {
      stubDatabaseEnv({ DATABASE_URL: `file://${dir}` });
      const database = createDatabaseConnection();
      try {
        const rows = await selectRows<{ one: number }>(
          database.client,
          sql`select 1 as one`,
        );
        expect(rows).toEqual([{ one: 1 }]);
      } finally {
        await database.close();
      }
      // PGlite wrote its files there, so that is the database it opened.
      expect(readdirSync(dir)).not.toEqual([]);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  test("rejects a DATABASE_URL of an unknown form", () => {
    stubDatabaseEnv({ DATABASE_URL: "mysql://localhost/shows" });
    expect(() => createDatabaseConnection()).toThrow(
      /DATABASE_URL must start with/,
    );
  });

  test("reads DATABASE_USERNAME and DATABASE_PASSWORD", () => {
    stubDatabaseEnv({
      DATABASE_URL: "postgres://localhost:5432/shows",
      DATABASE_PASSWORD: "secret",
    });
    expect(() => createDatabaseConnection()).toThrow(
      "DATABASE_PASSWORD is set but DATABASE_USERNAME is not.",
    );
  });
});

describe("createDatabaseConnection(url)", () => {
  test("ignores the environment", async () => {
    stubDatabaseEnv({ DATABASE_URL: "mysql://localhost/shows" });
    const database = createDatabaseConnection("memory://");
    await database.close();
  });
});
