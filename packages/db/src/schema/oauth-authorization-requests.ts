import { integer, pgTable, text, unique } from "drizzle-orm/pg-core";
import { createdAt, id, instant } from "./columns.ts";
import { oauthClients } from "./oauth-clients.ts";
import { users } from "./users.ts";

/**
 * An authorization in progress: from `/authorize`, through Google sign-in and the
 * consent page, until a code is issued. Short-lived (minutes). The browser holds its
 * handle in a cookie; only the handle's hash is stored. The Google PKCE verifier and
 * nonce are stored as-is because they are sent to Google.
 */
export const oauthAuthorizationRequests = pgTable(
  "oauth_authorization_requests",
  {
    id: id(),
    handleHash: text("handle_hash").notNull(),
    clientId: integer("client_id")
      .notNull()
      .references(() => oauthClients.id, { onDelete: "cascade" }),
    redirectUri: text("redirect_uri").notNull(),
    /** The client's `state`, echoed back on its redirect. */
    state: text("state"),
    codeChallenge: text("code_challenge").notNull(),
    resource: text("resource").notNull(),
    scopes: text("scopes").array().notNull(),
    googleCodeVerifier: text("google_code_verifier").notNull(),
    googleNonce: text("google_nonce").notNull(),
    /** Set once Google sign-in has identified the user. */
    userId: integer("user_id").references(() => users.id, {
      onDelete: "cascade",
    }),
    expiresAt: instant("expires_at").notNull(),
    createdAt: createdAt(),
  },
  (table) => [unique().on(table.handleHash)],
);
