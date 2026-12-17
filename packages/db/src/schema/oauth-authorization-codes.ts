import { index, integer, pgTable, text, unique } from "drizzle-orm/pg-core";
import { createdAt, id, instant } from "./columns.ts";
import { oauthGrants } from "./oauth-grants.ts";

/** Authorization codes, stored as SHA-256 hashes; each can be exchanged once. */
export const oauthAuthorizationCodes = pgTable(
  "oauth_authorization_codes",
  {
    id: id(),
    codeHash: text("code_hash").notNull(),
    grantId: integer("grant_id")
      .notNull()
      .references(() => oauthGrants.id, { onDelete: "cascade" }),
    redirectUri: text("redirect_uri").notNull(),
    codeChallenge: text("code_challenge").notNull(),
    expiresAt: instant("expires_at").notNull(),
    usedAt: instant("used_at"),
    createdAt: createdAt(),
  },
  (table) => [
    unique().on(table.codeHash),
    index("oauth_authorization_codes_grant_id_idx").on(table.grantId),
  ],
);
