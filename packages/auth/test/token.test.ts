import { oauthGrants, type Database } from "@live-show-tracker/db";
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
import { OTHER_RESOURCE, testDeps, type TestDeps } from "./helpers/deps.ts";
import {
  authorizeToCode,
  Browser,
  exchange,
  pkcePair,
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

/** A client, a code for it, and the code's verifier. */
async function codeFor(client: RegisteredClient) {
  const { verifier, challenge } = pkcePair();
  const code = await authorizeToCode(new Browser(app), { client, challenge });
  return { code, verifier };
}

describe("authorization code exchange", () => {
  test("a DCR public client gets an access token and a refresh token", async () => {
    const client = await registerClient(app);
    const { code, verifier } = await codeFor(client);
    const response = await tokenRequest(app, client, {
      grant_type: "authorization_code",
      code,
      code_verifier: verifier,
      redirect_uri: client.redirectUri,
    });
    expect(response.status).toBe(200);
    expect(response.headers.get("cache-control")).toBe("no-store");
    expect(await response.json()).toEqual({
      access_token: expect.stringMatching(/^lst_at_/),
      refresh_token: expect.stringMatching(/^lst_rt_/),
      token_type: "Bearer",
      expires_in: 3600,
      scope: "shows:read shows:write",
    });
  });

  test("a metadata document client gets tokens", async () => {
    const clientId = "https://client.example/oauth/client.json";
    deps.documents.serve(clientId, {
      client_id: clientId,
      redirect_uris: ["https://client.example/callback"],
      token_endpoint_auth_method: "none",
    });
    const client = { clientId, redirectUri: "https://client.example/callback" };
    const { code, verifier } = await codeFor(client);
    const { status, body } = await exchange(app, client, code, verifier);
    expect(status).toBe(200);
    expect(body.access_token).toMatch(/^lst_at_/);
  });

  test.each(["client_secret_basic", "client_secret_post"] as const)(
    "a %s client authenticates with its own method only",
    async (method) => {
      const client = await registerClient(app, method);
      const { code, verifier } = await codeFor(client);
      const params = {
        grant_type: "authorization_code",
        code,
        code_verifier: verifier,
        redirect_uri: client.redirectUri,
      };
      const otherMethod = method === "client_secret_basic" ? "post" : "basic";
      const wrong = await tokenRequest(app, client, params, otherMethod);
      expect(wrong.status).toBe(401);
      expect(await wrong.json()).toMatchObject({ error: "invalid_client" });
      expect((await tokenRequest(app, client, params)).status).toBe(200);
    },
  );

  test("a wrong client secret is invalid_client", async () => {
    const client = await registerClient(app, "client_secret_basic");
    const response = await tokenRequest(
      app,
      { ...client, secret: "lst_cs_wrong" },
      { grant_type: "authorization_code", code: "x", code_verifier: "y" },
    );
    expect(response.status).toBe(401);
    expect(response.headers.get("www-authenticate")).toMatch(/^Basic/);
  });

  describe("refused", () => {
    let client: RegisteredClient;
    let code: string;
    let verifier: string;
    beforeEach(async () => {
      client = await registerClient(app);
      ({ code, verifier } = await codeFor(client));
    });

    test("a missing PKCE verifier", async () => {
      const response = await tokenRequest(app, client, {
        grant_type: "authorization_code",
        code,
        redirect_uri: client.redirectUri,
      });
      expect(await response.json()).toMatchObject({ error: "invalid_request" });
    });

    test("a wrong PKCE verifier, which doesn't spend the code", async () => {
      const wrong = await exchange(app, client, code, pkcePair().verifier);
      expect(wrong.body.error).toBe("invalid_grant");
      expect((await exchange(app, client, code, verifier)).status).toBe(200);
    });

    test("an expired code", async () => {
      deps.clock.advance(Lifetime.authorizationCode);
      expect((await exchange(app, client, code, verifier)).body.error).toBe(
        "invalid_grant",
      );
    });

    test("a code presented by another client, which doesn't spend it", async () => {
      const other = await registerClient(app);
      expect((await exchange(app, other, code, verifier)).body.error).toBe(
        "invalid_grant",
      );
      expect((await exchange(app, client, code, verifier)).status).toBe(200);
    });

    test("a redirect_uri that isn't the one authorized", async () => {
      const response = await tokenRequest(app, client, {
        grant_type: "authorization_code",
        code,
        code_verifier: verifier,
        redirect_uri: `${client.redirectUri}/other`,
      });
      expect(await response.json()).toMatchObject({ error: "invalid_grant" });
    });

    test("a resource other than the grant's", async () => {
      const { body } = await exchange(app, client, code, verifier, {
        resource: OTHER_RESOURCE,
      });
      expect(body.error).toBe("invalid_target");
    });

    test("a reused code, which revokes the tokens from its first use", async () => {
      expect((await exchange(app, client, code, verifier)).status).toBe(200);
      expect((await exchange(app, client, code, verifier)).body.error).toBe(
        "invalid_grant",
      );
      const [grant] = await deps.db.select().from(oauthGrants);
      expect(grant!.revokedAt).toEqual(deps.now());
    });

    test("an unknown grant type", async () => {
      const response = await tokenRequest(app, client, {
        grant_type: "client_credentials",
      });
      expect(await response.json()).toMatchObject({
        error: "unsupported_grant_type",
      });
    });
  });
});
