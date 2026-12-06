// Runs on `npm install` (root postinstall). Creates the local PGlite database by
// applying migrations, but only when that database doesn't exist yet:
// - DATABASE_URL unset       → file://./packages/db/pgdata
// - DATABASE_URL file://…    → that folder (relative paths start at the repo root)
// - memory:// or postgres:// → skip (nothing to persist / a server is never auto-migrated)
// Existing databases are left alone: run `npm run db:migrate` to apply new migrations.
import { spawnSync } from "node:child_process";
import { existsSync } from "node:fs";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { resolveDatabaseUrl } from "../src/database-url.ts";

const pkgDir = fileURLToPath(new URL("..", import.meta.url));
const repoRoot = resolve(pkgDir, "../..");
// Root .env (see .env.example), if present; variables already set win.
const envFile = resolve(repoRoot, ".env");
if (existsSync(envFile)) process.loadEnvFile(envFile);
const target = resolveDatabaseUrl(process.env, repoRoot);

if (target.kind !== "pglite") {
  console.log(
    `[db] DATABASE_URL is not a local PGlite folder; skipping migrate.`,
  );
  process.exit(0);
}

const dir = target.dir;
if (existsSync(dir)) {
  console.log(
    `[db] ${dir} exists; skipping migrate (run \`npm run db:migrate\` to apply new migrations).`,
  );
  process.exit(0);
}

console.log(`[db] No database at ${dir}; creating it from migrations.`);
const result = spawnSync("npx", ["drizzle-kit", "migrate"], {
  cwd: pkgDir,
  stdio: "inherit",
});
process.exit(result.status ?? 1);
