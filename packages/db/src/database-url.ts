import { resolve } from "node:path";

/**
 * The one rule for reading the database settings, shared by
 * `createDatabaseConnection()`, drizzle.config.ts and scripts/. Takes the repo root as an
 * argument: callers locate it differently (drizzle-kit's config loader has no
 * `import.meta.url`), and this file must import nothing relative.
 *
 * `DATABASE_URL` must start with one of:
 * - `file://<folder>`: on-disk PGlite. `file://` is our own marker, stripped here; a
 *   relative folder starts at the repo root (where `.env` lives), whatever the cwd.
 * - `memory://`: in-memory PGlite (tests).
 * - `postgres://` / `postgresql://`: a Postgres server. `DATABASE_USERNAME` and
 *   `DATABASE_PASSWORD`, when set, are percent-encoded into it after the protocol.
 */

/** The database settings, as found in `process.env` or a `.env` file. */
export interface DatabaseEnv {
  DATABASE_URL?: string;
  DATABASE_USERNAME?: string;
  DATABASE_PASSWORD?: string;
}

/** Folder of the default local PGlite database, relative to the repo root. */
export const DEFAULT_PGLITE_PATH = "./packages/db/pgdata";

/** Used when `DATABASE_URL` is unset or empty. */
export const DEFAULT_DATABASE_URL = `file://${DEFAULT_PGLITE_PATH}`;

export type DatabaseTarget =
  /** A Postgres server, via node-postgres; `url` includes any credentials. */
  | { kind: "postgres"; url: string }
  /** An in-memory PGlite database (tests). */
  | { kind: "memory"; url: string }
  /** An on-disk PGlite database in `dir` (absolute). */
  | { kind: "pglite"; dir: string };

const FILE = "file://";

export function resolveDatabaseUrl(
  env: DatabaseEnv,
  repoRoot: string,
): DatabaseTarget {
  const url = env.DATABASE_URL || DEFAULT_DATABASE_URL;

  if (url.startsWith(FILE)) {
    const path = url.slice(FILE.length);
    if (!path)
      throw new Error("DATABASE_URL is file:// with no folder after it.");
    return { kind: "pglite", dir: resolve(repoRoot, path) };
  }
  if (url.startsWith("memory://")) return { kind: "memory", url };
  if (/^postgres(ql)?:\/\//.test(url))
    return { kind: "postgres", url: withCredentials(url, env) };

  // Never echo the value: it may hold a password.
  throw new Error(
    "DATABASE_URL must start with file://, memory://, postgres:// or postgresql:// " +
      "(a PGlite folder is written file://./path or file:///absolute/path).",
  );
}

/** Put DATABASE_USERNAME / DATABASE_PASSWORD into a postgres URL, if either is set. */
function withCredentials(url: string, env: DatabaseEnv): string {
  const username = env.DATABASE_USERNAME ?? "";
  const password = env.DATABASE_PASSWORD ?? "";
  if (!username && !password) return url;
  if (!username)
    throw new Error("DATABASE_PASSWORD is set but DATABASE_USERNAME is not.");

  const parsed = new URL(url);
  if (parsed.username || parsed.password) {
    throw new Error(
      "DATABASE_URL already contains a username or password; set credentials either " +
        "there or in DATABASE_USERNAME/DATABASE_PASSWORD, not both.",
    );
  }
  if (!parsed.hostname) {
    throw new Error(
      "DATABASE_USERNAME/DATABASE_PASSWORD need a host in DATABASE_URL.",
    );
  }
  // encodeURIComponent covers characters the URL setters leave alone (notably %).
  parsed.username = encodeURIComponent(username);
  if (password) parsed.password = encodeURIComponent(password);
  return parsed.href;
}
