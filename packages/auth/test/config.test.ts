import { describe, expect, test } from "vitest";
import { loadAuthConfig } from "../src/config.ts";
import { loadIntrospectionConfig } from "../src/introspection-config.ts";

const complete = {
  AUTH_ISSUER_URL: "http://localhost:7469",
  AUTH_RESOURCES: "http://localhost:7471/mcp",
  GOOGLE_CLIENT_ID: "google-id",
  GOOGLE_CLIENT_SECRET: "google-secret",
  AUTH_INTROSPECTION_CLIENT_ID: "api",
  AUTH_INTROSPECTION_SECRET: "api-secret",
};

describe("loadAuthConfig", () => {
  test("canonicalises the issuer and resources", () => {
    const config = loadAuthConfig({
      ...complete,
      AUTH_ISSUER_URL: "https://Auth.Example/",
      AUTH_RESOURCES: "https://API.example/mcp, https://other.example/",
    });
    expect(config.issuer).toBe("https://auth.example");
    // The first resource is the default for requests that name none.
    expect(config.resources).toEqual([
      "https://api.example/mcp",
      "https://other.example",
    ]);
  });

  test("listens on the issuer's port, or its scheme's default", () => {
    const portFor = (issuer: string) =>
      loadAuthConfig({ ...complete, AUTH_ISSUER_URL: issuer }).port;
    expect(portFor("http://localhost:7469")).toBe(7469);
    expect(portFor("https://auth.example:8443")).toBe(8443);
    expect(portFor("https://auth.example")).toBe(443);
    expect(portFor("http://localhost")).toBe(80);
  });

  test("names every missing variable at once; empty counts as missing", () => {
    expect(() => loadAuthConfig({ GOOGLE_CLIENT_ID: "" })).toThrowError(
      /AUTH_ISSUER_URL is required[\s\S]*AUTH_INTROSPECTION_CLIENT_ID is required[\s\S]*AUTH_INTROSPECTION_SECRET is required[\s\S]*AUTH_RESOURCES is required[\s\S]*GOOGLE_CLIENT_ID is required[\s\S]*GOOGLE_CLIENT_SECRET is required/,
    );
  });

  test("refuses a plain-http issuer that isn't localhost", () => {
    expect(() =>
      loadAuthConfig({ ...complete, AUTH_ISSUER_URL: "http://auth.example" }),
    ).toThrowError(/must use https/);
    expect(
      loadAuthConfig({ ...complete, AUTH_ISSUER_URL: "http://localhost:7469" })
        .issuer,
    ).toBe("http://localhost:7469");
  });

  test("refuses an issuer with a path", () => {
    expect(() =>
      loadAuthConfig({
        ...complete,
        AUTH_ISSUER_URL: "https://example.com/auth",
      }),
    ).toThrowError(/no path/);
  });

  test("refuses a resource with a fragment", () => {
    expect(() =>
      loadAuthConfig({
        ...complete,
        AUTH_RESOURCES: "https://api.example/mcp#x",
      }),
    ).toThrowError(/AUTH_RESOURCES/);
  });
});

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
