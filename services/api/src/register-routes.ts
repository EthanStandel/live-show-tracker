import type { Hono } from "hono";
import { requireScopes } from "./auth/require-scopes.ts";
import type { ApiEnv, ApiHandler, AuthenticatedHandler } from "./deps.ts";

/**
 * A route as its file in `src/routes/` exports it: the arguments of Hono's `app.on()`.
 * The method is part of it so that a list of routes can be registered at once.
 */
type Route<RouteHandler> = readonly [
  method: "GET" | "POST" | "PUT" | "PATCH" | "DELETE" | "ALL",
  path: string | readonly string[],
  ...handlers: RouteHandler[],
];

/** Every route, listed under the access it needs. */
export type RouteTable = {
  /** Anyone, with no token. A handler that reads `caller` doesn't type-check here. */
  noAuth: readonly Route<ApiHandler>[];
  /** A signed-in user whose token has `shows:read`. */
  read: readonly Route<AuthenticatedHandler>[];
  /** A signed-in user whose token has both `shows:read` and `shows:write`. */
  readWrite: readonly Route<AuthenticatedHandler>[];
};

/**
 * Register every route behind its group's middleware.
 *
 * The middleware goes on each route rather than on a sub-app per group: a sub-app
 * mounted at `/` runs its `use()` middleware for every path, so one group's check would
 * also run for the other groups' routes and turn unknown paths into 401s.
 */
export function registerRoutes(app: Hono<ApiEnv>, routes: RouteTable): void {
  for (const [method, path, ...handlers] of routes.noAuth) {
    app.on(method, [path].flat(), ...handlers);
  }
  const requireRead = requireScopes(["shows:read"]);
  for (const [method, path, ...handlers] of routes.read) {
    app.on(method, [path].flat(), requireRead, ...handlers);
  }
  const requireReadWrite = requireScopes(["shows:read", "shows:write"]);
  for (const [method, path, ...handlers] of routes.readWrite) {
    app.on(method, [path].flat(), requireReadWrite, ...handlers);
  }
}
