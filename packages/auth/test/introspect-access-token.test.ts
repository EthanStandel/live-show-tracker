import { describe, expect, test } from "vitest";
import {
  introspectAccessToken,
  IntrospectionError,
} from "../src/introspect-access-token.ts";
import type { IntrospectionConfig } from "../src/introspection-config.ts";

// Against the real auth service (active, inactive, wrong resource, refused
// credentials): services/auth/test/introspect-access-token.test.ts. These cover the
// failures that need no service at all.

const RESOURCE = "https://api.test/mcp";
const config: IntrospectionConfig = {
  issuer: "https://auth.test",
  clientId: "api",
  secret: "api-introspection-secret",
};

describe("introspectAccessToken without a usable answer", () => {
  test("an unreachable auth service throws", async () => {
    await expect(
      introspectAccessToken("lst_at_x", RESOURCE, config, {
        fetch: async () => {
          throw new TypeError("fetch failed");
        },
      }),
    ).rejects.toBeInstanceOf(IntrospectionError);
  });

  test("an answer it can't read throws rather than counting as inactive", async () => {
    await expect(
      introspectAccessToken("lst_at_x", RESOURCE, config, {
        fetch: async () => Response.json({ active: "yes" }),
      }),
    ).rejects.toBeInstanceOf(IntrospectionError);
  });
});
