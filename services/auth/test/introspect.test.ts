import { users, type Database } from "@live-show-tracker/db";
import {
  afterAll,
  beforeAll,
  beforeEach,
  describe,
  expect,
  test,
} from "vitest";
import { createAuthApp, type AuthApp } from "../src/app.ts";
import { epochSeconds, Lifetime } from "../src/lifetimes.ts";
import { emptyAuthTables, openTestDatabase } from "./helpers/database.ts";
import { ISSUER, RESOURCE, testDeps, type TestDeps } from "./helpers/deps.ts";
import {
  connect,
  introspect,
  registerClient,
  tokenRequest,
  type RegisteredClient,
} from "./helpers/flow.ts";

let database: Database;
let deps: TestDeps;
let app: AuthApp;
let client: RegisteredClient;
let tokens: Awaited<ReturnType<typeof connect>>;

beforeAll(async () => {
  database = await openTestDatabase();
});
beforeEach(async () => {
  await emptyAuthTables(database.client);
  deps = testDeps(database.client);
  app = createAuthApp(deps, { log: false });
  client = await registerClient(app);
  tokens = await connect(app, client);
});
afterAll(() => database.close());

describe("introspection", () => {
  test("a valid access token answers with its user, client, resource, scopes and times", async () => {
    const [user] = await deps.db.select().from(users);
    const { status, body } = await introspect(app, tokens.accessToken);
    expect(status).toBe(200);
    expect(body).toEqual({
      active: true,
      sub: String(user!.id),
      client_id: client.clientId,
      aud: RESOURCE,
      scope: "shows:read shows:write",
      iat: epochSeconds(deps.now()),
      exp: epochSeconds(deps.now()) + 3600,
      iss: ISSUER,
      token_type: "Bearer",
    });
  });

  test("an expired access token is inactive", async () => {
    deps.clock.advance(Lifetime.accessToken);
    expect((await introspect(app, tokens.accessToken)).body).toEqual({
      active: false,
    });
  });

  test("an access token whose grant was revoked is inactive", async () => {
    // Reusing the rotated refresh token revokes the grant.
    const refresh = (token: string) =>
      tokenRequest(app, client, {
        grant_type: "refresh_token",
        refresh_token: token,
      });
    await refresh(tokens.refreshToken);
    await refresh(tokens.refreshToken);
    expect((await introspect(app, tokens.accessToken)).body).toEqual({
      active: false,
    });
  });

  test.each([
    ["an unknown token", "lst_at_unknown"],
    ["a malformed token", "not-a-token"],
  ])("%s is inactive", async (_what, token) => {
    expect((await introspect(app, token)).body).toEqual({ active: false });
  });

  test("a refresh token is never active here", async () => {
    expect((await introspect(app, tokens.refreshToken)).body).toEqual({
      active: false,
    });
  });

  test.each([
    ["no credentials", null],
    ["a wrong secret", { clientId: "api", secret: "wrong" }],
    ["a wrong id", { clientId: "web", secret: "api-introspection-secret" }],
    // A registered OAuth client's credentials don't count either.
    ["a chat host's client id", { clientId: "lst_client_x", secret: "" }],
  ])("a caller with %s is refused", async (_what, credentials) => {
    const { status, body } = await introspect(
      app,
      tokens.accessToken,
      credentials,
    );
    expect(status).toBe(401);
    expect(body).toMatchObject({ error: "invalid_client" });
  });
});
