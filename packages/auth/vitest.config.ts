import { defineConfig } from "vitest/config";

// Tests build the app with createAuthApp() and in-memory databases (see test/helpers/):
// nothing reads the root .env during tests.
export default defineConfig({
  test: {},
});
