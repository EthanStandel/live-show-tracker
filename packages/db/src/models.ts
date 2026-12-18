/**
 * Model types for every table, inferred from the schema: never write these by hand.
 * `X` is a row as read; `NewX` is what an insert accepts (`id` is optional: the
 * database assigns it). Types only: this file compiles to `dist/models.d.ts`.
 */
import type {
  actRole,
  acts,
  artistGenres,
  artists,
  genres,
  oauthAccessTokens,
  oauthAuthorizationCodes,
  oauthAuthorizationRequests,
  oauthClientAuthMethod,
  oauthClientKind,
  oauthClients,
  oauthGrants,
  oauthRefreshTokens,
  showAudience,
  shows,
  users,
  venues,
} from "./schema.ts";

export type User = typeof users.$inferSelect;
export type NewUser = typeof users.$inferInsert;

export type Venue = typeof venues.$inferSelect;
export type NewVenue = typeof venues.$inferInsert;

export type Genre = typeof genres.$inferSelect;
export type NewGenre = typeof genres.$inferInsert;

export type Artist = typeof artists.$inferSelect;
export type NewArtist = typeof artists.$inferInsert;

/** One genre on one artist (`artist_genres`). */
export type ArtistGenre = typeof artistGenres.$inferSelect;
export type NewArtistGenre = typeof artistGenres.$inferInsert;

export type Show = typeof shows.$inferSelect;
export type NewShow = typeof shows.$inferInsert;

/** `"headliner" | "opener"` */
export type ActRole = (typeof actRole.enumValues)[number];

/** One artist on one show's bill (`acts`). */
export type Act = typeof acts.$inferSelect;
export type NewAct = typeof acts.$inferInsert;

/** One user in one show's audience (`show_audience`). */
export type ShowAudienceMember = typeof showAudience.$inferSelect;
export type NewShowAudienceMember = typeof showAudience.$inferInsert;

// Auth tables: written only by the auth service (services/auth).

/** `"metadata_document" | "dynamic"` */
export type OAuthClientKind = (typeof oauthClientKind.enumValues)[number];

/** `"none" | "client_secret_basic" | "client_secret_post"` */
export type OAuthClientAuthMethod =
  (typeof oauthClientAuthMethod.enumValues)[number];

export type OAuthClient = typeof oauthClients.$inferSelect;
export type NewOAuthClient = typeof oauthClients.$inferInsert;

/** An authorization in progress, between `/authorize` and its code. */
export type OAuthAuthorizationRequest =
  typeof oauthAuthorizationRequests.$inferSelect;
export type NewOAuthAuthorizationRequest =
  typeof oauthAuthorizationRequests.$inferInsert;

export type OAuthGrant = typeof oauthGrants.$inferSelect;
export type NewOAuthGrant = typeof oauthGrants.$inferInsert;

export type OAuthAuthorizationCode =
  typeof oauthAuthorizationCodes.$inferSelect;
export type NewOAuthAuthorizationCode =
  typeof oauthAuthorizationCodes.$inferInsert;

export type OAuthAccessToken = typeof oauthAccessTokens.$inferSelect;
export type NewOAuthAccessToken = typeof oauthAccessTokens.$inferInsert;

export type OAuthRefreshToken = typeof oauthRefreshTokens.$inferSelect;
export type NewOAuthRefreshToken = typeof oauthRefreshTokens.$inferInsert;
