import { describe, expect, test } from "vitest";
import { createApiApp } from "../src/app.ts";
import { API_URL, ISSUER, RESOURCE, testDeps } from "./helpers/deps.ts";

const app = createApiApp(testDeps(), { log: false });

describe("protected resource metadata", () => {
  test("is served at both well-known paths, from the configured URLs", async () => {
    for (const path of [
      "/.well-known/oauth-protected-resource/mcp",
      "/.well-known/oauth-protected-resource",
    ]) {
      const response = await app.request(path);
      expect(response.status).toBe(200);
      expect(await response.json()).toEqual({
        resource: RESOURCE,
        authorization_servers: [ISSUER],
        scopes_supported: ["shows:read", "shows:write"],
        bearer_methods_supported: ["header"],
      });
    }
  });
});

describe("/mcp", () => {
  test("without a token, points the host to a metadata URL that exists", async () => {
    const response = await app.request("/mcp", { method: "POST" });
    expect(response.status).toBe(401);
    const url = /resource_metadata="([^"]+)"/.exec(
      response.headers.get("www-authenticate") ?? "",
    )?.[1];
    expect(url).toMatch(new RegExp(`^${API_URL}/`));
    expect((await app.request(url!)).status).toBe(200);
  });

  test("a host allowed only to read can connect", async () => {
    const response = await app.request("/mcp", {
      method: "POST",
      headers: { authorization: "Bearer read-token" },
    });
    expect(response.status).toBe(501);
  });
});
