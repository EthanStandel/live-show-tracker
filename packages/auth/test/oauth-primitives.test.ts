import { createHash } from "node:crypto";
import { describe, expect, test } from "vitest";
import { verifyPkce } from "../src/oauth/pkce.ts";
import { chooseResource } from "../src/oauth/resources.ts";
import { requestedScopes } from "../src/oauth/scopes.ts";
import { clientRedirectUrl } from "../src/oauth/responses.ts";

describe("requested scopes", () => {
  test("unknown scopes are dropped, not refused", () => {
    expect(requestedScopes("offline_access shows:read openid")).toEqual([
      "shows:read",
    ]);
  });

  test("no known scope means both", () => {
    expect(requestedScopes(undefined)).toEqual(["shows:read", "shows:write"]);
    expect(requestedScopes("offline_access")).toEqual([
      "shows:read",
      "shows:write",
    ]);
  });
});

describe("PKCE S256", () => {
  const verifier = "a".repeat(43) + "-._~";
  const challenge = createHash("sha256").update(verifier).digest("base64url");

  test("accepts the matching verifier", () => {
    expect(verifyPkce(verifier, challenge)).toBe(true);
  });

  test("refuses a different or malformed verifier", () => {
    expect(verifyPkce("b".repeat(47), challenge)).toBe(false);
    expect(verifyPkce("short", challenge)).toBe(false);
  });
});

describe("resources", () => {
  const allowed = ["https://api.example/mcp", "https://other.example"] as const;

  test("a request without a resource gets the default", () => {
    expect(chooseResource(undefined, allowed)).toEqual({
      ok: true,
      resource: "https://api.example/mcp",
    });
  });

  test("a listed resource is matched in canonical form", () => {
    expect(chooseResource("https://OTHER.example/", allowed)).toEqual({
      ok: true,
      resource: "https://other.example",
    });
  });

  test("an unlisted resource is invalid_target", () => {
    expect(chooseResource("https://evil.example/mcp", allowed)).toMatchObject({
      ok: false,
      error: "invalid_target",
    });
    expect(chooseResource("https://api.example/mcp/", allowed)).toMatchObject({
      ok: false,
    });
  });
});

test("every client redirect carries iss, and state when given", () => {
  const url = new URL(
    clientRedirectUrl(
      "https://host.example/cb?keep=1",
      "https://auth.example",
      "xyz",
      { code: "c", ignored: undefined },
    ),
  );
  expect(Object.fromEntries(url.searchParams)).toEqual({
    keep: "1",
    code: "c",
    state: "xyz",
    iss: "https://auth.example",
  });
});
