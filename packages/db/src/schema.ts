/**
 * Drizzle schema (PostgreSQL): the single source of truth for tables, one file per
 * table in ./schema/, relations in ./schema/relations.ts. This file only re-exports
 * them: it is what the client, drizzle-kit and the package entry point load. After
 * changing the schema, run `npm run db:generate` to write a migration into ./drizzle.
 * A new table file must be added below, or drizzle-kit and the client won't see it.
 *
 * Venues, artists, genres and shows are a catalog shared by every user; a user's own
 * record is their rows in `show_audience`. The database enforces structure only
 * (keys, uniqueness, lowercase genres); validating input is the API's job.
 *
 * Deletes follow ownership: removing a user or a show removes its join rows, while
 * removing a venue, artist or genre that something still points at is refused.
 *
 * The `oauth_*` tables belong to the auth service (`@live-show-tracker/auth`): only it
 * writes them. Deleting a user or a client removes every auth row that points at it.
 */
export * from "./schema/users.ts";
export * from "./schema/venues.ts";
export * from "./schema/genres.ts";
export * from "./schema/artists.ts";
export * from "./schema/artist-genres.ts";
export * from "./schema/shows.ts";
export * from "./schema/acts.ts";
export * from "./schema/show-audience.ts";
export * from "./schema/oauth-clients.ts";
export * from "./schema/oauth-authorization-requests.ts";
export * from "./schema/oauth-grants.ts";
export * from "./schema/oauth-authorization-codes.ts";
export * from "./schema/oauth-access-tokens.ts";
export * from "./schema/oauth-refresh-tokens.ts";
export * from "./schema/relations.ts";
