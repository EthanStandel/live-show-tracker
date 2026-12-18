import { describe, expect, test } from "vitest";
import { loadIntrospectionConfig } from "../src/introspection-config.ts";

describe("loadIntrospectionConfig", () => {
  test("needs only the issuer and the introspection credentials", () => {
    expect(
      loadIntrospectionConfig({
        AUTH_ISSUER_URL: "https://Auth.Example/",
        AUTH_INTROSPECTION_CLIENT_ID: "api",
        AUTH_INTROSPECTION_SECRET: "api-secret",
      }),
    ).toEqual({
      issuer: "https://auth.example",
      clientId: "api",
      secret: "api-secret",
    });
  });

  test("names every missing variable at once", () => {
    expect(() => loadIntrospectionConfig({})).toThrowError(
      /AUTH_ISSUER_URL is required[\s\S]*AUTH_INTROSPECTION_CLIENT_ID is required[\s\S]*AUTH_INTROSPECTION_SECRET is required/,
    );
  });
});
