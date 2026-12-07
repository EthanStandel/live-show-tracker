import { existsSync } from "node:fs";
import { resolve } from "node:path";
import { defineConfig } from "drizzle-kit";
import { resolveDatabaseUrl } from "./src/database-url.ts";

// drizzle-kit runs with packages/db as cwd; the repo root holds .env and is where
// relative file:// paths start (same rule as createDatabaseConnection()).
const repoRoot = resolve("../..");

// Root .env (see .env.example), if present; variables already set win.
const envFile = resolve(repoRoot, ".env");
if (existsSync(envFile)) process.loadEnvFile(envFile);

const target = resolveDatabaseUrl(process.env, repoRoot);

export default defineConfig({
  dialect: "postgresql",
  schema: "./src/schema.ts",
  out: "./drizzle",
  ...(target.kind === "postgres"
    ? { dbCredentials: { url: target.url } }
    : {
        driver: "pglite",
        dbCredentials: {
          url: target.kind === "memory" ? target.url : target.dir,
        },
      }),
});
