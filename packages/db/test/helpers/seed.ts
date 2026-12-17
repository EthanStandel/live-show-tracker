import {
  acts,
  artistGenres,
  artists,
  genres,
  showAudience,
  shows,
  users,
  venues,
  type DatabaseClient,
} from "../../src/index.ts";
import { emptyTables } from "./database.ts";

/**
 * A small, fixed data set for tests: two users, two venues, three genres, three artists
 * and two shows, with their bills and audiences. Artist and comedian names other than
 * Silverstein are made up.
 *
 * - Rock show at The Fillmore: Silverstein headlining, The Lanterns opening; Alice and
 *   Bob in the audience.
 * - Comedy show at the Comedy Cellar, no door time: Sam Rivera headlining; Alice only.
 */
export async function resetAndSeed(client: DatabaseClient) {
  await emptyTables(client);

  const [alice, bob] = await client
    .insert(users)
    .values([
      {
        email: "alice@example.com",
        username: "Alice Moreno",
        home: "500 Castro St, San Francisco, CA 94114",
      },
      { email: "bob@example.com", username: "xXxMetalHeadxXx" },
    ])
    .returning();

  const [fillmore, comedyCellar] = await client
    .insert(venues)
    .values([
      {
        name: "The Fillmore",
        address: "1805 Geary Blvd, San Francisco, CA 94115",
      },
      {
        name: "Comedy Cellar",
        address: "117 MacDougal St, New York, NY 10012",
      },
    ])
    .returning();

  const [rock, postHardcore, standUp] = await client
    .insert(genres)
    .values([
      { name: "rock" },
      { name: "post-hardcore" },
      { name: "stand-up comedy" },
    ])
    .returning();

  const [silverstein, lanterns, samRivera] = await client
    .insert(artists)
    .values([
      { name: "Silverstein" },
      { name: "The Lanterns" },
      { name: "Sam Rivera" },
    ])
    .returning();

  await client.insert(artistGenres).values([
    { artistId: silverstein.id, genreId: rock.id },
    { artistId: silverstein.id, genreId: postHardcore.id },
    { artistId: lanterns.id, genreId: postHardcore.id },
    { artistId: samRivera.id, genreId: standUp.id },
  ]);

  const [rockShow, comedyShow] = await client
    .insert(shows)
    .values([
      {
        venueId: fillmore.id,
        doorTime: new Date("2026-03-14T19:00:00-07:00"),
        showTime: new Date("2026-03-14T20:00:00-07:00"),
      },
      {
        venueId: comedyCellar.id,
        showTime: new Date("2027-01-20T21:30:00-05:00"),
      },
    ])
    .returning();

  await client.insert(acts).values([
    { showId: rockShow.id, artistId: silverstein.id, role: "headliner" },
    { showId: rockShow.id, artistId: lanterns.id, role: "opener" },
    { showId: comedyShow.id, artistId: samRivera.id, role: "headliner" },
  ]);

  await client.insert(showAudience).values([
    { showId: rockShow.id, userId: alice.id },
    { showId: rockShow.id, userId: bob.id },
    { showId: comedyShow.id, userId: alice.id },
  ]);

  return {
    users: { alice, bob },
    venues: { fillmore, comedyCellar },
    genres: { rock, postHardcore, standUp },
    artists: { silverstein, lanterns, samRivera },
    shows: { rockShow, comedyShow },
  };
}

export type Seed = Awaited<ReturnType<typeof resetAndSeed>>;
