import { index, integer, pgTable, text, unique } from "drizzle-orm/pg-core";
import { createdAt, id, instant } from "./columns.ts";
import { oauthGrants } from "./oauth-grants.ts";

/** Opaque access tokens, stored as SHA-256 hashes. */
export const oauthAccessTokens = pgTable(
  "oauth_access_tokens",
  {
    id: id(),
    tokenHash: text("token_hash").notNull(),
    grantId: integer("grant_id")
      .notNull()
      .references(() => oauthGrants.id, { onDelete: "cascade" }),
    /** The grant's scopes, or fewer if a refresh asked for less. */
    scopes: text("scopes").array().notNull(),
    expiresAt: instant("expires_at").notNull(),
    revokedAt: instant("revoked_at"),
    createdAt: createdAt(),
  },
  (table) => [
    unique().on(table.tokenHash),
    index("oauth_access_tokens_grant_id_idx").on(table.grantId),
    index("oauth_access_tokens_expires_at_idx").on(table.expiresAt),
  ],
);
