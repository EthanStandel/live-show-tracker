import { eq } from "drizzle-orm";
import { afterAll, beforeAll, expect, test } from "vitest";
import { type Database } from "../src/index.ts";
import { openTestDatabase } from "./helpers/database.ts";
import { resetAndSeed, type Seed } from "./helpers/seed.ts";

// A relations() entry with the wrong fields still type-checks and quietly joins the
// wrong rows. One query from each side of every relation, read once: nothing writes.

let database: Database;
let seed: Seed;

beforeAll(async () => {
  database = await openTestDatabase();
  seed = await resetAndSeed(database.client);
});

afterAll(() => database.close());

test("every relation nests the right rows", async () => {
  const { client } = database;

  const show = await client.query.shows.findFirst({
    where: (show) => eq(show.id, seed.shows.rockShow.id),
    with: {
      venue: true,
      acts: { with: { artist: true } },
      audience: { with: { user: true } },
    },
  });
  expect(show?.venue.name).toBe("The Fillmore");
  expect(
    show?.acts.map((act) => `${act.role}: ${act.artist.name}`).sort(),
  ).toEqual(["headliner: Silverstein", "opener: The Lanterns"]);
  expect(show?.audience.map((member) => member.user.username).sort()).toEqual([
    "Alice Moreno",
    "xXxMetalHeadxXx",
  ]);

  const user = await client.query.users.findFirst({
    where: (user) => eq(user.id, seed.users.bob.id),
    with: { audience: { with: { show: true } } },
  });
  expect(user?.audience.map((member) => member.show.id)).toEqual([
    seed.shows.rockShow.id,
  ]);

  const venue = await client.query.venues.findFirst({
    where: (venue) => eq(venue.id, seed.venues.comedyCellar.id),
    with: { shows: true },
  });
  expect(venue?.shows.map((show) => show.id)).toEqual([
    seed.shows.comedyShow.id,
  ]);

  const artist = await client.query.artists.findFirst({
    where: (artist) => eq(artist.id, seed.artists.samRivera.id),
    with: { genres: { with: { genre: true } }, acts: { with: { show: true } } },
  });
  expect(artist?.genres.map((link) => link.genre.name)).toEqual([
    "stand-up comedy",
  ]);
  expect(artist?.acts.map((act) => act.show.id)).toEqual([
    seed.shows.comedyShow.id,
  ]);

  const genre = await client.query.genres.findFirst({
    where: (genre) => eq(genre.id, seed.genres.postHardcore.id),
    with: { artists: { with: { artist: true } } },
  });
  expect(genre?.artists.map((link) => link.artist.name).sort()).toEqual([
    "Silverstein",
    "The Lanterns",
  ]);
});
