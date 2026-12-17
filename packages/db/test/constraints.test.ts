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
  oauthAccessTokens,
  oauthAuthorizationCodes,
  oauthAuthorizationRequests,
  oauthClients,
  oauthGrants,
  oauthRefreshTokens,
  showAudience,
  shows,
  users,
  venues,
  type Database,
  type DatabaseClient,
} from "../src/index.ts";
import {
  expectPgError,
  openTestDatabase,
  PgError,
} from "./helpers/database.ts";
import { resetAndSeed, type Seed } from "./helpers/seed.ts";

// migrations.test.ts already checks that every constraint in schema.ts exists. These
// tests cover what existence doesn't show: our own check expression, the shape of the
// acts constraint, and what each foreign key does on delete.

let database: Database;
let client: DatabaseClient;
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

  test("a user or an OAuth client takes its auth rows with it", async () => {
    const insertClient = async (clientId: string) => {
      const [row] = await client
        .insert(oauthClients)
        .values({
          clientId,
          kind: "dynamic",
          redirectUris: ["https://host.example/callback"],
          tokenEndpointAuthMethod: "none",
        })
        .returning();
      return row!;
    };
    // One chain per (user, client): a grant with a code and both tokens, and an
    // authorization request.
    const insertChain = async (userId: number, oauthClientId: number) => {
      const [grant] = await client
        .insert(oauthGrants)
        .values({
          clientId: oauthClientId,
          userId,
          resource: "https://api.example/mcp",
          scopes: ["shows:read"],
        })
        .returning();
      const later = new Date(Date.now() + 60_000);
      const hash = `${userId}-${oauthClientId}`;
      await client.insert(oauthAuthorizationCodes).values({
        codeHash: hash,
        grantId: grant!.id,
        redirectUri: "https://host.example/callback",
        codeChallenge: "challenge",
        expiresAt: later,
      });
      await client.insert(oauthAccessTokens).values({
        tokenHash: hash,
        grantId: grant!.id,
        scopes: ["shows:read"],
        expiresAt: later,
      });
      await client
        .insert(oauthRefreshTokens)
        .values({ tokenHash: hash, grantId: grant!.id, expiresAt: later });
      await client.insert(oauthAuthorizationRequests).values({
        handleHash: hash,
        clientId: oauthClientId,
        redirectUri: "https://host.example/callback",
        codeChallenge: "challenge",
        resource: "https://api.example/mcp",
        scopes: ["shows:read"],
        googleCodeVerifier: "verifier",
        googleNonce: "nonce",
        userId,
        expiresAt: later,
      });
    };
    const kept = await insertClient("kept");
    const removed = await insertClient("removed");
    const { alice, bob } = seed.users;
    await insertChain(alice.id, kept.id);
    await insertChain(bob.id, kept.id);
    await insertChain(bob.id, removed.id);

    await client.delete(users).where(eq(users.id, alice.id));
    await client.delete(oauthClients).where(eq(oauthClients.id, removed.id));

    // Only Bob's chain with the kept client survives, in every auth table.
    const survivor = `${bob.id}-${kept.id}`;
    for (const [table, hashColumn] of [
      [oauthAuthorizationCodes, oauthAuthorizationCodes.codeHash],
      [oauthAccessTokens, oauthAccessTokens.tokenHash],
      [oauthRefreshTokens, oauthRefreshTokens.tokenHash],
      [oauthAuthorizationRequests, oauthAuthorizationRequests.handleHash],
    ] as const) {
      const rows = await client.select({ hash: hashColumn }).from(table);
      expect(rows).toEqual([{ hash: survivor }]);
    }
    expect(await client.select().from(oauthGrants)).toEqual([
      expect.objectContaining({ userId: bob.id, clientId: kept.id }),
    ]);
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
