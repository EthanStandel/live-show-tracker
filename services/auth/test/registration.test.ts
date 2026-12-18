import { eq } from "drizzle-orm";
import { oauthClients, type Database } from "@live-show-tracker/db";
import {
  afterAll,
  beforeAll,
  beforeEach,
  describe,
  expect,
  test,
} from "vitest";
import { createAuthApp, type AuthApp } from "../src/app.ts";
import { matchesHash } from "../src/oauth/secrets.ts";
import { emptyAuthTables, openTestDatabase } from "./helpers/database.ts";
import { testDeps, type TestDeps } from "./helpers/deps.ts";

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

const register = (body: unknown) =>
  app.request("/register", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });

const stored = async (clientId: string) => {
  const [row] = await deps.db
    .select()
    .from(oauthClients)
    .where(eq(oauthClients.clientId, clientId));
  return row!;
};

describe("dynamic client registration", () => {
  test("a public client gets an ID and no secret", async () => {
    const response = await register({
      client_name: "Gemini CLI MCP Client",
      redirect_uris: ["http://localhost:7777/oauth/callback"],
      token_endpoint_auth_method: "none",
      grant_types: ["authorization_code", "refresh_token"],
      scope: "ignored",
    });
    expect(response.status).toBe(201);
    expect(response.headers.get("cache-control")).toBe("no-store");
    const body = (await response.json()) as Record<string, unknown>;
    expect(body).toMatchObject({
      token_endpoint_auth_method: "none",
      redirect_uris: ["http://localhost:7777/oauth/callback"],
    });
    expect(body).not.toHaveProperty("client_secret");
    expect(await stored(body.client_id as string)).toMatchObject({
      kind: "dynamic",
      secretHash: null,
    });
  });

  test("a confidential client (the default) gets its secret once; only its hash is stored", async () => {
    const response = await register({
      redirect_uris: ["https://host.example/callback"],
    });
    const body = (await response.json()) as Record<string, string | number>;
    expect(body.token_endpoint_auth_method).toBe("client_secret_basic");
    expect(body.client_secret_expires_at).toBe(0);
    const secret = body.client_secret as string;
    expect(secret).toMatch(/^lst_cs_/);

    const row = await stored(body.client_id as string);
    expect(row.secretHash).not.toContain(secret);
    expect(matchesHash(secret, row.secretHash!)).toBe(true);
  });

  test.each([
    [
      "a plain-http, non-loopback redirect URI",
      { redirect_uris: ["http://host.example/cb"] },
      "invalid_redirect_uri",
    ],
    ["no redirect URIs", { redirect_uris: [] }, "invalid_redirect_uri"],
    [
      "a redirect URI with a fragment",
      { redirect_uris: ["https://host.example/cb#x"] },
      "invalid_redirect_uri",
    ],
    [
      "an unsupported auth method",
      {
        redirect_uris: ["https://host.example/cb"],
        token_endpoint_auth_method: "private_key_jwt",
      },
      "invalid_client_metadata",
    ],
    [
      "an unsupported grant type",
      {
        redirect_uris: ["https://host.example/cb"],
        grant_types: ["client_credentials"],
      },
      "invalid_client_metadata",
    ],
  ])("refuses %s", async (_what, body, error) => {
    const response = await register(body);
    expect(response.status).toBe(400);
    expect(await response.json()).toMatchObject({ error });
    expect(await deps.db.select().from(oauthClients)).toEqual([]);
  });
});
