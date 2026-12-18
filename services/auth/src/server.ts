import { serve } from "@hono/node-server";
import { createDatabaseConnection } from "@live-show-tracker/db";
import { createAuthApp } from "./app.ts";
import { cleanStaleAuthDataFromDatabase } from "./clean-stale-auth-data.ts";
import { fetchPublicDocument } from "./clients/safe-fetch.ts";
import { loadAuthConfig } from "./config.ts";
import { createGoogleSignIn } from "./google.ts";
import { GOOGLE_CALLBACK_PATH } from "./routes/google-callback.ts";

// Entry point: `npm run auth-service:dev` (src, with --watch) or
// `npm run auth-service:start` (dist).
// Both npm scripts pass `--env-file-if-exists=../../.env` (npm runs them from this
// package's folder), so the root .env is in process.env already; variables set in
// the shell win.

const CLEAN_STALE_AUTH_DATA_EVERY = 60 * 60 * 1000;

const config = loadAuthConfig();
const database = createDatabaseConnection();
const app = createAuthApp({
  db: database.client,
  config,
  signIn: createGoogleSignIn({
    clientId: config.google.clientId,
    clientSecret: config.google.clientSecret,
    redirectUri: new URL(GOOGLE_CALLBACK_PATH, config.issuer).href,
  }),
  now: () => new Date(),
  fetchMetadataDocument: (url) => fetchPublicDocument(url),
});

const runCleanup = () =>
  cleanStaleAuthDataFromDatabase(database.client, new Date()).then(
    (counts) => {
      const removed = Object.entries(counts).filter(([, n]) => n > 0);
      if (removed.length > 0) {
        console.log(
          `stale auth data cleanup: removed ${removed.map(([what, n]) => `${n} ${what}`).join(", ")}`,
        );
      }
    },
    (error: unknown) => console.error("stale auth data cleanup failed:", error),
  );
await runCleanup();
const cleaning = setInterval(runCleanup, CLEAN_STALE_AUTH_DATA_EVERY);
cleaning.unref();

const server = serve({ fetch: app.fetch, port: config.port }, (info) => {
  console.log(
    `auth service listening on port ${info.port}; issuer ${config.issuer}`,
  );
});

let stopping = false;
const stop = () => {
  if (stopping) return;
  stopping = true;
  clearInterval(cleaning);
  server.close(() => {
    database.close().then(
      () => process.exit(0),
      () => process.exit(1),
    );
  });
};
process.on("SIGINT", stop);
process.on("SIGTERM", stop);
