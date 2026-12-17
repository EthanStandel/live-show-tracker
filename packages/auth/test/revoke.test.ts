import type { Database } from "@live-show-tracker/db";
import {
  afterAll,
  beforeAll,
  beforeEach,
  describe,
  expect,
  test,
} from "vitest";
import { createAuthApp, type AuthApp } from "../src/app.ts";
import { emptyAuthTables, openTestDatabase } from "./helpers/database.ts";
import { testDeps, type TestDeps } from "./helpers/deps.ts";
import {
  connect,
  introspect,
  registerClient,
  revoke,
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

const isActive = async (token: string) =>
  (await introspect(app, token)).body.active;

describe("revocation", () => {
  test("revoking an access token makes it inactive at once; the refresh token still works", async () => {
    expect((await revoke(app, client, tokens.accessToken)).status).toBe(200);
    expect(await isActive(tokens.accessToken)).toBe(false);
    const refreshed = await tokenRequest(app, client, {
      grant_type: "refresh_token",
      refresh_token: tokens.refreshToken,
    });
    expect(refreshed.status).toBe(200);
  });

  test("revoking a refresh token ends it and every access token issued from it", async () => {
    const refreshed = (await (
      await tokenRequest(app, client, {
        grant_type: "refresh_token",
        refresh_token: tokens.refreshToken,
      })
    ).json()) as { access_token: string; refresh_token: string };

    expect((await revoke(app, client, refreshed.refresh_token)).status).toBe(
      200,
    );
    expect(await isActive(tokens.accessToken)).toBe(false);
    expect(await isActive(refreshed.access_token)).toBe(false);
    const again = await tokenRequest(app, client, {
      grant_type: "refresh_token",
      refresh_token: refreshed.refresh_token,
    });
    expect(await again.json()).toMatchObject({ error: "invalid_grant" });
  });

  test("another client can't revoke a token, though it's still told 200", async () => {
    const other = await registerClient(app);
    expect((await revoke(app, other, tokens.accessToken)).status).toBe(200);
    expect((await revoke(app, other, tokens.refreshToken)).status).toBe(200);
    expect(await isActive(tokens.accessToken)).toBe(true);
  });

  test("an unknown token answers 200", async () => {
    expect((await revoke(app, client, "lst_rt_unknown")).status).toBe(200);
    expect((await revoke(app, client, "whatever")).status).toBe(200);
  });

  test("an unauthenticated caller is refused", async () => {
    const response = await revoke(
      app,
      { ...client, clientId: "lst_client_nobody" },
      tokens.accessToken,
    );
    expect(response.status).toBe(401);
    expect(await isActive(tokens.accessToken)).toBe(true);
  });
});
