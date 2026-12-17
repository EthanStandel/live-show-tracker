import { eq } from "drizzle-orm";
import {
  oauthAuthorizationRequests,
  oauthClients,
  oauthRefreshTokens,
  type Database,
} from "@live-show-tracker/db";
import {
  afterAll,
  beforeAll,
  beforeEach,
  describe,
  expect,
  test,
} from "vitest";
import { createAuthApp, type AuthApp } from "../src/app.ts";
import { cleanStaleAuthDataFromDatabase } from "../src/clean-stale-auth-data.ts";
import { Lifetime } from "../src/lifetimes.ts";
import { emptyAuthTables, openTestDatabase } from "./helpers/database.ts";
import { testDeps, type TestDeps } from "./helpers/deps.ts";
import {
  authorizeUrl,
  Browser,
  connect,
  registerClient,
  tokenRequest,
} from "./helpers/flow.ts";

let database: Database;
let deps: TestDeps;
let app: AuthApp;

beforeAll(async () => {
  database = await openTestDatabase();
});
beforeEach(async () => {
  await emptyAuthTables(database.client);
  deps = testDeps(database.client);
  app = createAuthApp(deps, { log: false });
});
afterAll(() => database.close());

const run = () => cleanStaleAuthDataFromDatabase(deps.db, deps.now());
/** Advance to just before `ms` from now, clean up; then past it, clean up. */
async function boundary(ms: number) {
  deps.clock.advance(ms - 1);
  const before = await run();
  deps.clock.advance(1);
  const after = await run();
  return { before, after };
}

describe("DCR clients", () => {
  test("one that never received a token is deleted after 24 hours", async () => {
    await registerClient(app);
    const { before, after } = await boundary(Lifetime.unusedDynamicClient);
    expect(before.dynamicClients).toBe(0);
    expect(after.dynamicClients).toBe(1);
    expect(await deps.db.select().from(oauthClients)).toEqual([]);
  });

  test("one whose last token is 30 days old, with no live refresh token, is deleted", async () => {
    const client = await registerClient(app);
    await connect(app, client);
    // The refresh token expires 30 days after issue, at the same moment.
    const { before, after } = await boundary(Lifetime.idleDynamicClient);
    expect(before.dynamicClients).toBe(0);
    expect(after.dynamicClients).toBe(1);
  });

  test("one that still holds a live refresh token is kept", async () => {
    const client = await registerClient(app, "client_secret_basic");
    const { refreshToken } = await connect(app, client);
    deps.clock.advance(Lifetime.idleDynamicClient - 60_000);
    // A confidential client's refresh slides its token's expiry and marks the client.
    await tokenRequest(app, client, {
      grant_type: "refresh_token",
      refresh_token: refreshToken,
    });
    deps.clock.advance(60_000);
    expect((await run()).dynamicClients).toBe(0);
    expect(await deps.db.select().from(oauthClients)).toHaveLength(1);
  });

  test("metadata document clients aren't touched", async () => {
    const clientId = "https://client.example/oauth/client.json";
    deps.documents.serve(clientId, {
      client_id: clientId,
      redirect_uris: ["https://client.example/callback"],
    });
    await new Browser(app).get(
      authorizeUrl({
        client: { clientId, redirectUri: "https://client.example/callback" },
      }),
    );
    deps.clock.advance(Lifetime.idleDynamicClient * 2);
    await run();
    expect(
      await deps.db
        .select()
        .from(oauthClients)
        .where(eq(oauthClients.clientId, clientId)),
    ).toHaveLength(1);
  });
});

describe("expired rows", () => {
  test("an authorization request is deleted at its expiry", async () => {
    const client = await registerClient(app);
    await new Browser(app).get(authorizeUrl({ client }));
    const { before, after } = await boundary(Lifetime.authorizationRequest);
    expect(before.authorizationRequests).toBe(0);
    expect(after.authorizationRequests).toBe(1);
    expect(await deps.db.select().from(oauthAuthorizationRequests)).toEqual([]);
  });

  test("a spent code is kept a day past its expiry, for reuse detection", async () => {
    // The client exchanged its code, so it isn't an unused client (deleted at 24 hours).
    await connect(app, await registerClient(app));
    const { before, after } = await boundary(
      Lifetime.authorizationCode + Lifetime.expiredCodeRetention,
    );
    expect(before.codes).toBe(0);
    expect(after.codes).toBe(1);
    // Its grant still has tokens, so it stays.
    expect(after.grants).toBe(0);
  });

  test("access tokens go at their expiry; refresh tokens, rotated ones included, at theirs", async () => {
    const client = await registerClient(app, "client_secret_basic");
    const { refreshToken } = await connect(app, client);
    const access = await boundary(Lifetime.accessToken);
    expect(access.before.accessTokens).toBe(0);
    expect(access.after.accessTokens).toBe(1);
    expect(await deps.db.select().from(oauthRefreshTokens)).toHaveLength(1);
    expect(refreshToken).toMatch(/^lst_rt_/);

    const refresh = await boundary(
      Lifetime.refreshToken - Lifetime.accessToken,
    );
    expect(refresh.before.refreshTokens).toBe(0);
    // With its last token gone, the grant goes too.
    expect(refresh.after).toMatchObject({ refreshTokens: 1, grants: 1 });
  });

  test("a rotated refresh token stays until it would have expired", async () => {
    const client = await registerClient(app);
    const { refreshToken } = await connect(app, client);
    await tokenRequest(app, client, {
      grant_type: "refresh_token",
      refresh_token: refreshToken,
    });
    deps.clock.advance(Lifetime.refreshToken - 1);
    await run();
    const rotated = (await deps.db.select().from(oauthRefreshTokens)).filter(
      (row) => row.rotatedAt !== null,
    );
    expect(rotated).toHaveLength(1);
  });
});
