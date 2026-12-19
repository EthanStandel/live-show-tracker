import { Hono } from "hono";
import type { ApiDeps, ApiEnv } from "./deps.ts";
import { requestLog } from "./logging.ts";
import { registerRoutes } from "./register-routes.ts";
import { mcpRoute } from "./routes/mcp.ts";
import { protectedResourceMetadataRoute } from "./routes/protected-resource-metadata.ts";

/** The app `createApiApp` builds. */
export type ApiApp = Hono<ApiEnv>;

export type ApiAppOptions = {
  /** Where request log lines go; `false` turns logging off (tests). */
  log?: ((line: string) => void) | false;
};

/**
 * The API service's HTTP app: one service with two front doors over the same
 * operations, the MCP endpoint for chat hosts and HTTP endpoints for the web app, so
 * ownership is enforced once. Every outside dependency comes in through `deps`, which
 * every handler reads from its request context (`c.get("deps")`), so tests can build
 * one app per database and config.
 */
export function createApiApp(
  deps: ApiDeps,
  options: ApiAppOptions = {},
): ApiApp {
  const app: ApiApp = new Hono<ApiEnv>();
  if (options.log !== false) app.use(requestLog(options.log));
  app.use(async (c, next) => {
    c.set("deps", deps);
    await next();
  });

  registerRoutes(app, {
    noAuth: [protectedResourceMetadataRoute],
    read: [
      // Serves write tools too, but a user may allow a host to read only, so it has to
      // connect with `shows:read`. Each write tool must check `shows:write` itself.
      mcpRoute,
    ],
    readWrite: [],
  });
  return app;
}
