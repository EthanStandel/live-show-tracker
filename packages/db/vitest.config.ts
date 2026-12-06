import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    // Tests get a fresh in-memory database from createDb(): no folders, nothing left behind.
    env: { DATABASE_URL: "memory://" },
  },
});
