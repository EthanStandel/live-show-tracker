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
import { clientForAuthorization } from "../src/clients/clients.ts";
import { UnsafeTargetError } from "../src/clients/safe-fetch.ts";
import { loadMetadataDocument } from "../src/clients/metadata-document.ts";
import { Lifetime } from "../src/lifetimes.ts";
import { emptyAuthTables, openTestDatabase } from "./helpers/database.ts";
import { ISSUER, testDeps, type TestDeps } from "./helpers/deps.ts";

const CLIENT_ID = "https://client.example/oauth/client.json";
const valid = {
  client_id: CLIENT_ID,
  client_name: "Example Host",
  redirect_uris: ["https://client.example/callback"],
  token_endpoint_auth_method: "none",
};

const load = (document: unknown, status = 200, clientId = CLIENT_ID) =>
  loadMetadataDocument(clientId, ISSUER, async () => ({
    status,
    body: typeof document === "string" ? document : JSON.stringify(document),
  }));

describe("document validation", () => {
  test("a valid document gives its metadata", async () => {
    expect(await load(valid)).toEqual({
      ok: true,
      metadata: {
        clientId: CLIENT_ID,
        name: "Example Host",
        redirectUris: ["https://client.example/callback"],
      },
    });
  });

  test.each([
    [
      "a client_id that isn't its URL",
      { ...valid, client_id: "https://other.example/c" },
    ],
    [
      "no `none` auth method",
      { ...valid, token_endpoint_auth_method: "private_key_jwt" },
    ],
    [
      "auth methods that leave out `none`",
      { ...valid, token_endpoint_auth_methods_supported: ["private_key_jwt"] },
    ],
    ["a client secret", { ...valid, client_secret: "shh" }],
    ["no redirect URIs", { ...valid, redirect_uris: [] }],
    [
      "a plain-http redirect URI",
      { ...valid, redirect_uris: ["http://client.example/cb"] },
    ],
    [
      "no authorization_code grant",
      { ...valid, grant_types: ["client_credentials"] },
    ],
    ["something that isn't JSON", "<html>"],
  ])("refuses %s", async (_what, document) => {
    expect(await load(document)).toMatchObject({ ok: false, transient: false });
  });

  test("refuses a non-200 answer; a 5xx is transient", async () => {
    expect(await load(valid, 404)).toMatchObject({
      ok: false,
      transient: false,
    });
    expect(await load(valid, 503)).toMatchObject({
      ok: false,
      transient: true,
    });
  });

  test("refuses this server's own issuer as a client ID", async () => {
    const own = `${ISSUER}/client.json`;
    expect(await load({ ...valid, client_id: own }, 200, own)).toMatchObject({
      ok: false,
    });
  });

  test("refuses a client ID URL without a path", async () => {
    const bare = "https://client.example";
    expect(await load({ ...valid, client_id: bare }, 200, bare)).toMatchObject({
      ok: false,
    });
  });

  test("an unsafe target is reported, not thrown", async () => {
    const result = await loadMetadataDocument(CLIENT_ID, ISSUER, async () => {
      throw new UnsafeTargetError("private");
    });
    expect(result).toMatchObject({ ok: false, transient: false });
  });
});

describe("stored metadata document clients", () => {
  let database: Database;
  let deps: TestDeps;

  beforeAll(async () => {
    database = await openTestDatabase();
  });
  beforeEach(async () => {
    await emptyAuthTables(database.client);
    deps = testDeps(database.client);
  });
  afterAll(() => database.close());

  const storedRows = () =>
    deps.db
      .select()
      .from(oauthClients)
      .where(eq(oauthClients.clientId, CLIENT_ID));

  test("the first valid fetch creates the client", async () => {
    deps.documents.serve(CLIENT_ID, valid);
    const result = await clientForAuthorization(deps, CLIENT_ID);
    expect(result).toMatchObject({
      ok: true,
      client: { kind: "metadata_document", tokenEndpointAuthMethod: "none" },
    });
    expect(await storedRows()).toHaveLength(1);
  });

  test("a copy under an hour old is reused; an older one is refetched", async () => {
    deps.documents.serve(CLIENT_ID, valid);
    await clientForAuthorization(deps, CLIENT_ID);
    deps.clock.advance(Lifetime.metadataDocument - 1);
    await clientForAuthorization(deps, CLIENT_ID);
    expect(deps.documents.fetches).toBe(1);

    deps.documents.serve(CLIENT_ID, {
      ...valid,
      redirect_uris: ["https://client.example/new-callback"],
    });
    deps.clock.advance(2);
    const result = await clientForAuthorization(deps, CLIENT_ID);
    expect(deps.documents.fetches).toBe(2);
    expect(result).toMatchObject({
      ok: true,
      client: { redirectUris: ["https://client.example/new-callback"] },
    });
  });

  test("a failed fetch stores nothing", async () => {
    deps.documents.serve(CLIENT_ID, {
      ...valid,
      client_id: "https://x.example/y",
    });
    expect(await clientForAuthorization(deps, CLIENT_ID)).toMatchObject({
      ok: false,
    });
    expect(await storedRows()).toEqual([]);
  });
});
