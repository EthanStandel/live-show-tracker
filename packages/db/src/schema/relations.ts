import { relations } from "drizzle-orm";
import { acts } from "./acts.ts";
import { artistGenres } from "./artist-genres.ts";
import { artists } from "./artists.ts";
import { genres } from "./genres.ts";
import { oauthAccessTokens } from "./oauth-access-tokens.ts";
import { oauthAuthorizationCodes } from "./oauth-authorization-codes.ts";
import { oauthAuthorizationRequests } from "./oauth-authorization-requests.ts";
import { oauthClients } from "./oauth-clients.ts";
import { oauthGrants } from "./oauth-grants.ts";
import { oauthRefreshTokens } from "./oauth-refresh-tokens.ts";
import { showAudience } from "./show-audience.ts";
import { shows } from "./shows.ts";
import { users } from "./users.ts";
import { venues } from "./venues.ts";

/**
 * Relations: what `client.query.*.findMany({ with })` can nest, and what Drizzle
 * Studio shows. They describe the foreign keys in the table files and add nothing to
 * the database. Kept in one file, apart from the tables, because each relation pair
 * points both ways and would otherwise make the table files import each other.
 */

export const usersRelations = relations(users, ({ many }) => ({
  audience: many(showAudience),
  oauthGrants: many(oauthGrants),
}));

export const venuesRelations = relations(venues, ({ many }) => ({
  shows: many(shows),
}));

export const genresRelations = relations(genres, ({ many }) => ({
  artists: many(artistGenres),
}));

export const artistsRelations = relations(artists, ({ many }) => ({
  genres: many(artistGenres),
  acts: many(acts),
}));

export const artistGenresRelations = relations(artistGenres, ({ one }) => ({
  artist: one(artists, {
    fields: [artistGenres.artistId],
    references: [artists.id],
  }),
  genre: one(genres, {
    fields: [artistGenres.genreId],
    references: [genres.id],
  }),
}));

export const showsRelations = relations(shows, ({ one, many }) => ({
  venue: one(venues, { fields: [shows.venueId], references: [venues.id] }),
  acts: many(acts),
  audience: many(showAudience),
}));

export const actsRelations = relations(acts, ({ one }) => ({
  show: one(shows, { fields: [acts.showId], references: [shows.id] }),
  artist: one(artists, { fields: [acts.artistId], references: [artists.id] }),
}));

export const showAudienceRelations = relations(showAudience, ({ one }) => ({
  show: one(shows, { fields: [showAudience.showId], references: [shows.id] }),
  user: one(users, { fields: [showAudience.userId], references: [users.id] }),
}));

export const oauthClientsRelations = relations(oauthClients, ({ many }) => ({
  authorizationRequests: many(oauthAuthorizationRequests),
  grants: many(oauthGrants),
}));

export const oauthAuthorizationRequestsRelations = relations(
  oauthAuthorizationRequests,
  ({ one }) => ({
    client: one(oauthClients, {
      fields: [oauthAuthorizationRequests.clientId],
      references: [oauthClients.id],
    }),
    user: one(users, {
      fields: [oauthAuthorizationRequests.userId],
      references: [users.id],
    }),
  }),
);

export const oauthGrantsRelations = relations(oauthGrants, ({ one, many }) => ({
  client: one(oauthClients, {
    fields: [oauthGrants.clientId],
    references: [oauthClients.id],
  }),
  user: one(users, { fields: [oauthGrants.userId], references: [users.id] }),
  codes: many(oauthAuthorizationCodes),
  accessTokens: many(oauthAccessTokens),
  refreshTokens: many(oauthRefreshTokens),
}));

export const oauthAuthorizationCodesRelations = relations(
  oauthAuthorizationCodes,
  ({ one }) => ({
    grant: one(oauthGrants, {
      fields: [oauthAuthorizationCodes.grantId],
      references: [oauthGrants.id],
    }),
  }),
);

export const oauthAccessTokensRelations = relations(
  oauthAccessTokens,
  ({ one }) => ({
    grant: one(oauthGrants, {
      fields: [oauthAccessTokens.grantId],
      references: [oauthGrants.id],
    }),
  }),
);

export const oauthRefreshTokensRelations = relations(
  oauthRefreshTokens,
  ({ one }) => ({
    grant: one(oauthGrants, {
      fields: [oauthRefreshTokens.grantId],
      references: [oauthGrants.id],
    }),
  }),
);
