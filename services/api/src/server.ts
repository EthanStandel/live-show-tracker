import { serve } from "@hono/node-server";
import { introspectAccessToken } from "@live-show-tracker/auth";
import { createApiApp } from "./app.ts";
import { loadApiConfig } from "./config.ts";

// Entry point: `npm run api-service:dev` (src, with --watch) or
// `npm run api-service:start` (dist).
// Both npm scripts pass `--env-file-if-exists=../../.env` (npm runs them from this
// package's folder), so the root .env is in process.env already; variables set in
// the shell win.

// Every protected request waits on the auth service, so a stuck one must not hang them.
const TOKEN_CHECK_TIMEOUT = 5_000;

const config = loadApiConfig();
const app = createApiApp({
  config,
  checkAccessToken: (token, resource) =>
    introspectAccessToken(token, resource, config.authService, {
      fetch: (input, init) =>
        fetch(input, {
          ...init,
          signal: AbortSignal.timeout(TOKEN_CHECK_TIMEOUT),
        }),
    }),
});

const server = serve({ fetch: app.fetch, port: config.port }, (info) => {
  console.log(`API service listening on port ${info.port}; URL ${config.url}`);
});

let stopping = false;
const stop = () => {
  if (stopping) return;
  stopping = true;
  server.close(() => process.exit(0));
};
process.on("SIGINT", stop);
process.on("SIGTERM", stop);
