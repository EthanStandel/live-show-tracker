import { eq } from "drizzle-orm";
import {
  afterAll,
  beforeAll,
  beforeEach,
  describe,
  expect,
  test,
} from "vitest";
import {
  acts,
  artistGenres,
  artists,
  genres,
  showAudience,
  shows,
  users,
  venues,
  type Database,
} from "../src/index.ts";
import {
  expectPgError,
  openTestDatabase,
  PgError,
  type Client,
} from "./helpers/database.ts";
import { resetAndSeed, type Seed } from "./helpers/seed.ts";

// migrations.test.ts already checks that every constraint in schema.ts exists. These
// tests cover what existence doesn't show: our own check expression, the shape of the
// acts constraint, and what each foreign key does on delete.

let database: Database;
let client: Client;
let seed: Seed;

beforeAll(async () => {
  database = await openTestDatabase();
  client = database.client;
});

beforeEach(async () => {
  seed = await resetAndSeed(client);
});

afterAll(() => database.close());

describe("genres", () => {
  test("a duplicate name fails", async () => {
    await expectPgError(
      client.insert(genres).values({ name: "rock" }),
      PgError.uniqueViolation,
    );
  });

  test("a name with uppercase letters fails", async () => {
    await expectPgError(
      client.insert(genres).values({ name: "Jazz" }),
      PgError.checkViolation,
    );
  });
});

test("an artist can't be on the same show twice, even in another role", async () => {
  await expectPgError(
    client.insert(acts).values({
      showId: seed.shows.rockShow.id,
      artistId: seed.artists.silverstein.id,
      role: "opener",
    }),
    PgError.uniqueViolation,
  );
});

describe("deletes", () => {
  test("a show, user or artist takes its join rows with it", async () => {
    // An artist with genres but no shows, so it can be deleted.
    const [unbooked] = await client
      .insert(artists)
      .values({ name: "Unbooked Band" })
      .returning();
    await client
      .insert(artistGenres)
      .values({ artistId: unbooked.id, genreId: seed.genres.rock.id });

    await client.delete(shows).where(eq(shows.id, seed.shows.rockShow.id));
    await client.delete(users).where(eq(users.id, seed.users.alice.id));
    await client.delete(artists).where(eq(artists.id, unbooked.id));

    // The rock show's acts and audience are gone; the comedy show's act remains, and
    // the comedy show itself stays though Alice, its only audience member, is gone.
    expect(await client.select().from(acts)).toEqual([
      expect.objectContaining({ showId: seed.shows.comedyShow.id }),
    ]);
    expect(await client.select().from(showAudience)).toEqual([]);
    expect(await client.select().from(shows)).toEqual([
      expect.objectContaining({ id: seed.shows.comedyShow.id }),
    ]);
    expect(
      await client
        .select()
        .from(artistGenres)
        .where(eq(artistGenres.artistId, unbooked.id)),
    ).toEqual([]);
  });

  test.each([
    {
      what: "a venue that has shows",
      remove: () =>
        client.delete(venues).where(eq(venues.id, seed.venues.fillmore.id)),
    },
    {
      what: "an artist on a show's bill",
      remove: () =>
        client
          .delete(artists)
          .where(eq(artists.id, seed.artists.silverstein.id)),
    },
    {
      what: "a genre in use",
      remove: () =>
        client.delete(genres).where(eq(genres.id, seed.genres.rock.id)),
    },
  ])("deleting $what is refused", async ({ remove }) => {
    await expectPgError(remove(), PgError.restrictViolation);
  });
});
