import { pgEnum, pgTable, text, unique } from "drizzle-orm/pg-core";
import { createdAt, id, instant } from "./columns.ts";

/** How a client registered: a Client ID Metadata Document URL, or RFC 7591 DCR. */
export const oauthClientKind = pgEnum("oauth_client_kind", [
  "metadata_document",
  "dynamic",
]);

/** How a client authenticates at the token and revocation endpoints. */
export const oauthClientAuthMethod = pgEnum("oauth_client_auth_method", [
  "none",
  "client_secret_basic",
  "client_secret_post",
]);

/**
 * OAuth clients (chat hosts) known to the auth service (`services/auth`), which alone
 * writes this table. `clientId` is the public identifier (the metadata document URL,
 * or a generated ID for DCR); other auth tables point at `id`.
 */
export const oauthClients = pgTable(
  "oauth_clients",
  {
    id: id(),
    clientId: text("client_id").notNull(),
    kind: oauthClientKind("kind").notNull(),
    /** What the client calls itself: never trusted as its identity. */
    name: text("name"),
    redirectUris: text("redirect_uris").array().notNull(),
    tokenEndpointAuthMethod: oauthClientAuthMethod(
      "token_endpoint_auth_method",
    ).notNull(),
    /** SHA-256 of the DCR client secret; null for public clients. */
    secretHash: text("secret_hash"),
    /** When a metadata document client's document was last fetched. */
    metadataFetchedAt: instant("metadata_fetched_at"),
    /** When a token was last issued to this client; drives unused-client cleanup. */
    lastIssuedAt: instant("last_issued_at"),
    createdAt: createdAt(),
  },
  (table) => [unique().on(table.clientId)],
);
