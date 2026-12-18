import {
  oauthAccessTokens,
  oauthGrants,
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
import { Lifetime } from "../src/lifetimes.ts";
import { emptyAuthTables, openTestDatabase } from "./helpers/database.ts";
import { testDeps, type TestDeps } from "./helpers/deps.ts";
import {
  connect,
  registerClient,
  tokenRequest,
  type RegisteredClient,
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

const refresh = async (
  client: RegisteredClient,
  refreshToken: string,
  extra: Record<string, string> = {},
) => {
  const response = await tokenRequest(app, client, {
    grant_type: "refresh_token",
    refresh_token: refreshToken,
    ...extra,
  });
  return {
    status: response.status,
    body: (await response.json()) as Record<string, string | number>,
  };
};

describe("public clients", () => {
  let client: RegisteredClient;
  let first: Awaited<ReturnType<typeof connect>>;
  beforeEach(async () => {
    client = await registerClient(app, "none");
    first = await connect(app, client);
  });

  test("each refresh returns a new refresh token", async () => {
    const { status, body } = await refresh(client, first.refreshToken);
    expect(status).toBe(200);
    expect(body.refresh_token).toMatch(/^lst_rt_/);
    expect(body.refresh_token).not.toBe(first.refreshToken);
    expect(body.access_token).not.toBe(first.accessToken);
  });

  test("reusing a rotated token revokes the grant, its access tokens and the newer refresh token", async () => {
    const second = await refresh(client, first.refreshToken);
    expect((await refresh(client, first.refreshToken)).body.error).toBe(
      "invalid_grant",
    );
    expect(
      (await refresh(client, second.body.refresh_token as string)).body.error,
    ).toBe("invalid_grant");
    const [grant] = await deps.db.select().from(oauthGrants);
    expect(grant!.revokedAt).not.toBeNull();
    // Access tokens are inactive through their grant (checked by introspection tests).
    expect(await deps.db.select().from(oauthAccessTokens)).toHaveLength(2);
  });
});

describe("confidential clients", () => {
  test("keep their refresh token, and its 30 days start again at each use", async () => {
    const client = await registerClient(app, "client_secret_basic");
    const { refreshToken } = await connect(app, client);
    for (let i = 0; i < 3; i++) {
      deps.clock.advance(Lifetime.refreshToken - 60_000);
      const { status, body } = await refresh(client, refreshToken);
      expect(status).toBe(200);
      expect(body).not.toHaveProperty("refresh_token");
    }
    expect(await deps.db.select().from(oauthRefreshTokens)).toHaveLength(1);
  });
});

describe("refused", () => {
  let client: RegisteredClient;
  let refreshToken: string;
  beforeEach(async () => {
    client = await registerClient(app);
    ({ refreshToken } = await connect(app, client));
  });

  test("an expired refresh token", async () => {
    deps.clock.advance(Lifetime.refreshToken);
    expect((await refresh(client, refreshToken)).body.error).toBe(
      "invalid_grant",
    );
  });

  test("a revoked refresh token", async () => {
    await deps.db.update(oauthRefreshTokens).set({ revokedAt: deps.now() });
    expect((await refresh(client, refreshToken)).body.error).toBe(
      "invalid_grant",
    );
  });

  test("another client's refresh token", async () => {
    const other = await registerClient(app);
    expect((await refresh(other, refreshToken)).body.error).toBe(
      "invalid_grant",
    );
  });

  test("a scope beyond the grant", async () => {
    const readOnly = await registerClient(app);
    const tokens = await connect(app, readOnly, { write: false });
    expect(tokens.scope).toBe("shows:read");
    expect(
      (await refresh(readOnly, tokens.refreshToken, { scope: "shows:write" }))
        .body.error,
    ).toBe("invalid_scope");
  });
});

test("a narrower scope applies to the new access token only", async () => {
  const client = await registerClient(app);
  const { refreshToken } = await connect(app, client);
  const narrowed = await refresh(client, refreshToken, { scope: "shows:read" });
  expect(narrowed.body.scope).toBe("shows:read");
  const wide = await refresh(client, narrowed.body.refresh_token as string);
  expect(wide.body.scope).toBe("shows:read shows:write");
});
