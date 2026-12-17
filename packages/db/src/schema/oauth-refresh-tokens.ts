import { index, integer, pgTable, text, unique } from "drizzle-orm/pg-core";
import { createdAt, id, instant } from "./columns.ts";
import { oauthGrants } from "./oauth-grants.ts";

/**
 * Opaque refresh tokens, stored as SHA-256 hashes. A rotated token (`rotatedAt` set)
 * stays until it would have expired, so presenting it again is detected as reuse.
 */
export const oauthRefreshTokens = pgTable(
  "oauth_refresh_tokens",
  {
    id: id(),
    tokenHash: text("token_hash").notNull(),
    grantId: integer("grant_id")
      .notNull()
      .references(() => oauthGrants.id, { onDelete: "cascade" }),
    /** 30 days from the token's last use. */
    expiresAt: instant("expires_at").notNull(),
    rotatedAt: instant("rotated_at"),
    revokedAt: instant("revoked_at"),
    createdAt: createdAt(),
  },
  (table) => [
    unique().on(table.tokenHash),
    index("oauth_refresh_tokens_grant_id_idx").on(table.grantId),
    index("oauth_refresh_tokens_expires_at_idx").on(table.expiresAt),
  ],
);
