import { describe, expect, test } from "vitest";
import { loadApiConfig } from "../src/config.ts";

const complete = {
  API_URL: "http://localhost:7470",
  AUTH_ISSUER_URL: "http://localhost:7469",
  AUTH_INTROSPECTION_CLIENT_ID: "api",
  AUTH_INTROSPECTION_SECRET: "api-secret",
};

describe("loadApiConfig", () => {
  test("keeps only the URL's origin", () => {
    expect(
      loadApiConfig({ ...complete, API_URL: "https://API.example/" }).url,
    ).toBe("https://api.example");
  });

  test("listens on the URL's port, or its scheme's default", () => {
    const portFor = (url: string) =>
      loadApiConfig({ ...complete, API_URL: url }).port;
    expect(portFor("http://localhost:7470")).toBe(7470);
    expect(portFor("https://api.example:8443")).toBe(8443);
    expect(portFor("https://api.example")).toBe(443);
    expect(portFor("http://localhost")).toBe(80);
  });

  test("names every missing variable at once; empty counts as missing", () => {
    expect(() => loadApiConfig({ API_URL: "" })).toThrowError(
      /API_URL is required[\s\S]*AUTH_ISSUER_URL is required[\s\S]*AUTH_INTROSPECTION_CLIENT_ID is required[\s\S]*AUTH_INTROSPECTION_SECRET is required/,
    );
  });

  test("refuses plain http that isn't localhost", () => {
    expect(() =>
      loadApiConfig({ ...complete, API_URL: "http://api.example" }),
    ).toThrow(/must use https/);
  });

  // The MCP endpoint's path is the service's to choose (`/mcp`), not the URL's.
  test("refuses a URL with a path", () => {
    expect(() =>
      loadApiConfig({ ...complete, API_URL: "https://api.example/mcp" }),
    ).toThrow(/no path/);
  });
});
