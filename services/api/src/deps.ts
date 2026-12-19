import type { AccessTokenCheck } from "@live-show-tracker/auth";
import type { Handler } from "hono";
import type { ApiConfig } from "./config.ts";

/**
 * Everything the app depends on from outside, passed in so tests can substitute each
 * piece. The database and the clock go here as the endpoints that need them arrive.
 */
export type ApiDeps = {
  config: ApiConfig;
  /**
   * Check an access token issued for `resource` (production: `introspectAccessToken`,
   * which asks the auth service). Throws `IntrospectionError` when there's no answer.
   */
  checkAccessToken: (
    token: string,
    resource: string,
  ) => Promise<AccessTokenCheck>;
};

/** Who a request acts for, from its checked access token. */
export type Caller = Extract<AccessTokenCheck, { active: true }>;

/** The app's Hono environment: `createApiApp` puts the deps on every request. */
export type ApiEnv = { Variables: { deps: ApiDeps } };

/** The environment behind `requireScopes`, which adds the caller. */
export type AuthenticatedEnv = { Variables: { deps: ApiDeps; caller: Caller } };

/** An endpoint handler. It reads its dependencies with `c.get("deps")`. */
export type ApiHandler = Handler<ApiEnv>;

/**
 * A handler for a route that needs a token. `c.get("caller").userId` is the only
 * source of the user's identity: never take it from the request.
 */
export type AuthenticatedHandler = Handler<AuthenticatedEnv>;
