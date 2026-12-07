import { defineConfig } from "vitest/config";

// Tests open their own in-memory databases with createDatabaseConnection("memory://"):
// see test/helpers/database.ts. Nothing reads DATABASE_URL during tests.
export default defineConfig({
  test: {},
});
