import type { Database } from "@live-show-tracker/db";
import { afterAll, beforeAll, expect, test } from "vitest";
import { createAuthApp, type AuthApp } from "../src/app.ts";
import { openTestDatabase } from "./helpers/database.ts";
import { ISSUER, testDeps } from "./helpers/deps.ts";

let database: Database;
let app: AuthApp;

beforeAll(async () => {
  database = await openTestDatabase();
  app = createAuthApp(testDeps(database.client), { log: false });
});
afterAll(() => database.close());

test("the metadata names every endpoint and what the server supports", async () => {
  const response = await app.request("/.well-known/oauth-authorization-server");
  expect(response.status).toBe(200);
  expect(await response.json()).toEqual({
    issuer: ISSUER,
    authorization_endpoint: `${ISSUER}/authorize`,
    token_endpoint: `${ISSUER}/token`,
    registration_endpoint: `${ISSUER}/register`,
    revocation_endpoint: `${ISSUER}/revoke`,
    introspection_endpoint: `${ISSUER}/introspect`,
    response_types_supported: ["code"],
    response_modes_supported: ["query"],
    grant_types_supported: ["authorization_code", "refresh_token"],
    code_challenge_methods_supported: ["S256"],
    token_endpoint_auth_methods_supported: [
      "none",
      "client_secret_basic",
      "client_secret_post",
    ],
    revocation_endpoint_auth_methods_supported: [
      "none",
      "client_secret_basic",
      "client_secret_post",
    ],
    introspection_endpoint_auth_methods_supported: ["client_secret_basic"],
    scopes_supported: ["shows:read", "shows:write"],
    client_id_metadata_document_supported: true,
    authorization_response_iss_parameter_supported: true,
  });
});

test("OpenID Connect discovery isn't served", async () => {
  const response = await app.request("/.well-known/openid-configuration");
  expect(response.status).toBe(404);
});
