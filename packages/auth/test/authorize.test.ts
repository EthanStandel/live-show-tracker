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
import { Lifetime } from "../src/lifetimes.ts";
import { emptyAuthTables, openTestDatabase } from "./helpers/database.ts";
import { ISSUER, testDeps, type TestDeps } from "./helpers/deps.ts";
import { FAKE_SIGN_IN_AUTHORIZE } from "./helpers/fake-sign-in-provider.ts";
import {
  authorizeToRedirect,
  authorizeUrl,
  Browser,
  location,
  registerClient,
  signIn,
  type RegisteredClient,
} from "./helpers/flow.ts";

let database: Database;
let deps: TestDeps;
let app: AuthApp;
let browser: Browser;
let client: RegisteredClient;

beforeAll(async () => {
  database = await openTestDatabase();
});
beforeEach(async () => {
  await emptyAuthTables(database.client);
  deps = testDeps(database.client);
  app = createAuthApp(deps, { log: false });
  browser = new Browser(app);
  client = await registerClient(app);
});
afterAll(() => database.close());

const expectErrorPage = async (response: Response, status = 400) => {
  expect(response.status).toBe(status);
  expect(response.headers.get("location")).toBeNull();
  expect(await response.text()).toContain("Can't continue");
};

describe("problems shown here, never redirected", () => {
  test("an unknown client", async () => {
    await expectErrorPage(
      await browser.get(
        authorizeUrl({ client: { ...client, clientId: "lst_client_nope" } }),
      ),
    );
  });

  test("a redirect URI the client didn't register", async () => {
    await expectErrorPage(
      await browser.get(
        authorizeUrl({
          client: { ...client, redirectUri: `${client.redirectUri}/other` },
        }),
      ),
    );
  });

  test("a metadata document client whose document is invalid", async () => {
    const clientId = "https://client.example/oauth/client.json";
    deps.documents.serve(clientId, {
      client_id: "https://somewhere-else.example/client.json",
      redirect_uris: ["https://client.example/callback"],
    });
    await expectErrorPage(
      await browser.get(
        authorizeUrl({
          client: { clientId, redirectUri: "https://client.example/callback" },
        }),
      ),
    );
  });

  test("a parameter given twice", async () => {
    await expectErrorPage(
      await browser.get(`${authorizeUrl({ client })}&client_id=other`),
    );
  });
});

describe("problems sent back to the client, with state and iss", () => {
  test.each([
    ["no PKCE challenge", { code_challenge: null }, "invalid_request"],
    [
      "the plain PKCE method",
      { code_challenge_method: "plain" },
      "invalid_request",
    ],
    ["no PKCE method", { code_challenge_method: null }, "invalid_request"],
    [
      "a response type other than code",
      { response_type: "token" },
      "unsupported_response_type",
    ],
    [
      "a resource that isn't allowed",
      { resource: "https://evil.example/mcp" },
      "invalid_target",
    ],
  ])("%s", async (_what, overrides, error) => {
    const redirect = location(
      await browser.get(authorizeUrl({ client }, overrides)),
    );
    expect(redirect.origin + redirect.pathname).toBe(client.redirectUri);
    expect(Object.fromEntries(redirect.searchParams)).toMatchObject({
      error,
      state: "host-state",
      iss: ISSUER,
    });
  });
});

describe("the trip through Google", () => {
  test("a valid request goes to Google and sets the request cookie", async () => {
    const response = await browser.get(authorizeUrl({ client }));
    expect(location(response).href.startsWith(FAKE_SIGN_IN_AUTHORIZE)).toBe(
      true,
    );
    const cookie = response.headers.getSetCookie()[0]!;
    expect(cookie).toMatch(/^lst_auth_request=lst_ar_/);
    expect(cookie).toMatch(/HttpOnly/);
    expect(cookie).toMatch(/SameSite=Lax/);
    expect(cookie).toMatch(/Secure/);
  });

  test("a callback whose state isn't this browser's cookie is refused", async () => {
    const toGoogle = location(await browser.get(authorizeUrl({ client })));
    const state = toGoogle.searchParams.get("state")!;
    const otherBrowser = new Browser(app);
    await expectErrorPage(
      await otherBrowser.get(
        `/callback/google?code=google-code&state=${state}`,
      ),
    );
  });

  test("a request older than its lifetime can't be finished", async () => {
    const toGoogle = location(await browser.get(authorizeUrl({ client })));
    deps.clock.advance(Lifetime.authorizationRequest);
    const state = toGoogle.searchParams.get("state")!;
    await expectErrorPage(
      await browser.get(`/callback/google?code=google-code&state=${state}`),
    );
  });

  test("an unverified Google email is refused with access_denied", async () => {
    deps.signIn.identity = { ...deps.signIn.identity, emailVerified: false };
    const redirect = location(await signIn(browser, authorizeUrl({ client })));
    expect(Object.fromEntries(redirect.searchParams)).toMatchObject({
      error: "access_denied",
      state: "host-state",
      iss: ISSUER,
    });
  });

  test("cancelling at Google is access_denied", async () => {
    const redirect = location(
      await signIn(browser, authorizeUrl({ client }), {
        error: "access_denied",
      }),
    );
    expect(redirect.searchParams.get("error")).toBe("access_denied");
    expect(redirect.searchParams.get("iss")).toBe(ISSUER);
  });

  test("success sends a code back with state and iss, and clears the cookie", async () => {
    const redirect = await authorizeToRedirect(browser, { client });
    expect(redirect.searchParams.get("code")).toMatch(/^lst_ac_/);
    expect(redirect.searchParams.get("state")).toBe("host-state");
    expect(redirect.searchParams.get("iss")).toBe(ISSUER);
    expect(browser.cookies.size).toBe(0);
  });

  test("a metadata document client completes sign-in", async () => {
    const clientId = "https://client.example/oauth/client.json";
    deps.documents.serve(clientId, {
      client_id: clientId,
      client_name: "Example Host",
      redirect_uris: ["https://client.example/callback"],
      token_endpoint_auth_method: "none",
    });
    const redirect = await authorizeToRedirect(browser, {
      client: { clientId, redirectUri: "https://client.example/callback" },
    });
    expect(redirect.searchParams.get("code")).toMatch(/^lst_ac_/);
  });
});
