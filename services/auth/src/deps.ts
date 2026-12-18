import type { DatabaseClient } from "@live-show-tracker/db";
import type { Handler } from "hono";
import type { FetchedDocument } from "./clients/safe-fetch.ts";
import type { AuthConfig } from "./config.ts";
import type { SignInProvider } from "./sign-in-provider.ts";

/**
 * Everything the app depends on from outside, passed in so tests can substitute each
 * piece: an in-memory database, a fake sign-in provider, a controlled clock, and a
 * fetcher that never touches the network.
 */
export type AuthDeps = {
  db: DatabaseClient;
  config: AuthConfig;
  /** Where users sign in (production: Google, `createGoogleSignIn`). */
  signIn: SignInProvider;
  /** The current time. Every expiry check goes through this. */
  now: () => Date;
  /** Fetch a Client ID Metadata Document (production: `fetchPublicDocument`). */
  fetchMetadataDocument: (url: string) => Promise<FetchedDocument>;
};

/** The app's Hono environment: `createAuthApp` puts the deps on every request. */
export type AuthEnv = { Variables: { deps: AuthDeps } };

/** An endpoint handler. It reads its dependencies with `c.get("deps")`. */
export type AuthHandler = Handler<AuthEnv>;
