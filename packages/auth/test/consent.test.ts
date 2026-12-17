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
import { formActionSource } from "../src/pages/layout.ts";
import { emptyAuthTables, openTestDatabase } from "./helpers/database.ts";
import { ISSUER, testDeps, type TestDeps } from "./helpers/deps.ts";
import {
  answerConsent,
  authorizeToRedirect,
  authorizeUrl,
  Browser,
  consentHandle,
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

const grantedScopes = async () =>
  (
    await deps.db
      .select({ scopes: oauthGrants.scopes })
      .from(oauthGrants)
      .orderBy(oauthGrants.id)
  ).map((grant) => grant.scopes);

describe("consent", () => {
  test("the first authorization shows the page, naming the client by host", async () => {
    const page = await signIn(browser, authorizeUrl({ client }));
    expect(page.status).toBe(200);
    expect(page.headers.get("content-security-policy")).toContain(
      "frame-ancestors 'none'",
    );
    expect(page.headers.get("x-frame-options")).toBe("DENY");
    // The answer is a 303 to the client, which the browser checks against form-action.
    expect(page.headers.get("content-security-policy")).toContain(
      "form-action 'self' https://host.example;",
    );
    const html = await page.text();
    expect(html).toContain("host.example");
    expect(html).toContain("It calls itself “Test Host”");
    expect(html).toContain('name="write" value="on" checked');
  });

  test("a repeat for the same client shows the page again", async () => {
    await authorizeToRedirect(browser, { client });
    const again = await signIn(browser, authorizeUrl({ client }));
    expect(again.status).toBe(200);
    expect(await again.text()).toContain('action="/consent"');
  });

  test("connecting again with write unticked gives the new grant read only", async () => {
    await authorizeToRedirect(browser, { client });
    await authorizeToRedirect(browser, { client }, { write: false });
    expect(await grantedScopes()).toEqual([
      ["shows:read", "shows:write"],
      ["shows:read"],
    ]);
  });

  test("unticking write grants read only", async () => {
    await authorizeToRedirect(browser, { client }, { write: false });
    expect(await grantedScopes()).toEqual([["shows:read"]]);
  });

  test("deny sends access_denied back, with state and iss, and grants nothing", async () => {
    const page = await signIn(browser, authorizeUrl({ client }));
    const response = await answerConsent(browser, page, { decision: "deny" });
    expect(response.status).toBe(303);
    expect(Object.fromEntries(location(response).searchParams)).toMatchObject({
      error: "access_denied",
      state: "host-state",
      iss: ISSUER,
    });
    expect(await grantedScopes()).toEqual([]);
  });

  test("a post without this browser's cookie is refused", async () => {
    const page = await signIn(browser, authorizeUrl({ client }));
    const handle = await consentHandle(page);
    const response = await new Browser(app).post("/consent", {
      handle,
      decision: "approve",
      write: "on",
    });
    expect(response.status).toBe(400);
    expect(response.headers.get("content-security-policy")).toContain(
      "form-action 'self';",
    );
    expect(await grantedScopes()).toEqual([]);
  });
});

describe("formActionSource", () => {
  test("allows the redirect URI's origin, without its path or query", () => {
    expect(formActionSource("https://Host.example:8443/callback?x=1")).toBe(
      "https://host.example:8443",
    );
    expect(formActionSource("http://127.0.0.1:53000/callback")).toBe(
      "http://127.0.0.1:53000",
    );
  });

  test("allows the http scheme for the IPv6 loopback, which CSP can't name", () => {
    expect(formActionSource("http://[::1]:53000/callback")).toBe("http:");
  });

  test("allows nothing for a host CSP would misread", () => {
    for (const url of [
      "https://a;b.example/callback",
      "https://a'b.example/callback",
      "https://a,b.example/callback",
      "https://a*b.example/callback",
    ]) {
      expect(formActionSource(url)).toBeUndefined();
    }
  });
});
