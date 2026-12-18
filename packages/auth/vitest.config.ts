import { defineConfig } from "vitest/config";

// Unit tests only: no database and no network. How this package behaves against the
// real auth service is tested in services/auth (introspect-access-token.test.ts).
export default defineConfig({
  test: {},
});
