import { index, integer, pgTable, text } from "drizzle-orm/pg-core";
import { createdAt, id, instant } from "./columns.ts";
import { oauthClients } from "./oauth-clients.ts";
import { users } from "./users.ts";

/**
 * One completed authorization: a user let a client act on one resource with these
 * scopes. Its code, access tokens and refresh tokens point here, so revoking the
 * grant revokes the whole chain.
 */
export const oauthGrants = pgTable(
  "oauth_grants",
  {
    id: id(),
    clientId: integer("client_id")
      .notNull()
      .references(() => oauthClients.id, { onDelete: "cascade" }),
    userId: integer("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    resource: text("resource").notNull(),
    scopes: text("scopes").array().notNull(),
    revokedAt: instant("revoked_at"),
    createdAt: createdAt(),
  },
  (table) => [
    index("oauth_grants_user_id_idx").on(table.userId),
    index("oauth_grants_client_id_idx").on(table.clientId),
  ],
);
