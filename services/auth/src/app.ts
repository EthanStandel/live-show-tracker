import { Hono } from "hono";
import type { AuthDeps, AuthEnv } from "./deps.ts";
import { requestLog } from "./logging.ts";
import { authorize } from "./routes/authorize.ts";
import { consent } from "./routes/consent.ts";
import {
  GOOGLE_CALLBACK_PATH,
  googleCallback,
} from "./routes/google-callback.ts";
import { introspect } from "./routes/introspect.ts";
import { metadata } from "./routes/metadata.ts";
import { register } from "./routes/register.ts";
import { revoke } from "./routes/revoke.ts";
import { token } from "./routes/token.ts";

/** The app `createAuthApp` builds. */
export type AuthApp = Hono<AuthEnv>;

export type AuthAppOptions = {
  /** Where request log lines go; `false` turns logging off (tests). */
  log?: ((line: string) => void) | false;
};

/**
 * The auth service's HTTP app: an OAuth 2.1 authorization server for chat hosts, as
 * the MCP authorization spec describes it. Every outside dependency comes in through
 * `deps`, which every handler reads from its request context (`c.get("deps")`), so
 * tests can build one app per database, fake provider and clock.
 *
 * Hand-written on Hono rather than an OAuth server framework: `oidc-provider` is an
 * OpenID provider (it serves `/.well-known/openid-configuration`, stores tokens by
 * value and wants a key-value store), and `@node-oauth/oauth2-server` lacks Client ID
 * Metadata Documents, RFC 9207 `iss` and resource indicators. The surface is eight
 * routes and one page, and Hono's `app.request()` lets tests run without a port.
 */
export function createAuthApp(
  deps: AuthDeps,
  options: AuthAppOptions = {},
): AuthApp {
  const app: AuthApp = new Hono<AuthEnv>();
  if (options.log !== false) app.use(requestLog(options.log));
  app.use(async (c, next) => {
    c.set("deps", deps);
    await next();
  });

  app.get("/.well-known/oauth-authorization-server", metadata);
  app.post("/register", register);
  app.get("/authorize", authorize);
  app.get(GOOGLE_CALLBACK_PATH, googleCallback);
  app.post("/consent", consent);
  app.post("/token", token);
  app.post("/revoke", revoke);
  app.post("/introspect", introspect);
  return app;
}
