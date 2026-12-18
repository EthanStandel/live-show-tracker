import { describe, expect, test } from "vitest";
import { requestedScopes } from "../src/scopes.ts";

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
