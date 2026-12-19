import { Hono } from "hono";
import { describe, expect, test, vi } from "vitest";
import type { ApiEnv, ApiHandler, AuthenticatedHandler } from "../src/deps.ts";
import { registerRoutes, type RouteTable } from "../src/register-routes.ts";
import { API_URL, testDeps } from "./helpers/deps.ts";

const METADATA = `resource_metadata="${API_URL}/.well-known/oauth-protected-resource/mcp"`;

const open: ApiHandler = (c) => c.text("open");
const userId: AuthenticatedHandler = (c) =>
  c.json({ userId: c.get("caller").userId });

const deps = testDeps();
const app = new Hono<ApiEnv>();
app.use(async (c, next) => {
  c.set("deps", deps);
  await next();
});
registerRoutes(app, {
  noAuth: [["GET", ["/open", "/also-open"], open]],
  read: [["GET", "/shows", userId]],
  readWrite: [["POST", "/shows", userId]],
});

const get = (path: string, authorization?: string) =>
  app.request(path, { headers: authorization ? { authorization } : {} });
const post = (path: string, authorization?: string) =>
  app.request(path, {
    method: "POST",
    headers: authorization ? { authorization } : {},
  });

describe("registerRoutes", () => {
  test("noAuth routes need no token, on every path listed", async () => {
    expect((await get("/open")).status).toBe(200);
    expect((await get("/also-open")).status).toBe(200);
  });

  test("an unknown path is 404, not 401", async () => {
    expect((await get("/nowhere")).status).toBe(404);
  });

  test("read routes take any token with shows:read and know the caller", async () => {
    const response = await get("/shows", "Bearer read-token");
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ userId: 7 });
    expect((await get("/shows", "Bearer read-write-token")).status).toBe(200);
    expect((await get("/shows", "Bearer write-token")).status).toBe(403);
  });

  test("readWrite routes need both scopes, and the 403 names both", async () => {
    expect((await post("/shows", "Bearer read-write-token")).status).toBe(200);
    expect((await post("/shows", "Bearer write-token")).status).toBe(403);
    const refused = await post("/shows", "Bearer read-token");
    expect(refused.status).toBe(403);
    const challenge = refused.headers.get("www-authenticate");
    expect(challenge).toContain('error="insufficient_scope"');
    expect(challenge).toContain('scope="shows:read shows:write"');
    expect(challenge).toContain(METADATA);
  });

  // Naming a scope would make hosts ask for only that one (see bearerChallenge).
  test("a missing token is a 401 pointing to the metadata, naming no scope or error", async () => {
    for (const authorization of [undefined, "Basic abc", "Bearer"]) {
      const response = await get("/shows", authorization);
      expect(response.status).toBe(401);
      expect(response.headers.get("www-authenticate")).toBe(
        `Bearer ${METADATA}`,
      );
    }
  });

  test("a refused token is a 401 with invalid_token, naming no scope", async () => {
    const response = await get("/shows", "Bearer expired-token");
    expect(response.status).toBe(401);
    const challenge = response.headers.get("www-authenticate");
    expect(challenge).toContain('error="invalid_token"');
    expect(challenge).toContain(METADATA);
    expect(challenge).not.toContain("scope=");
  });

  test("a token in the query string is ignored", async () => {
    const response = await get("/shows?access_token=read-token");
    expect(response.status).toBe(401);
  });

  test("an auth service outage is a 503, not a refused token", async () => {
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    const response = await get("/shows", "Bearer outage-token");
    expect(response.status).toBe(503);
    expect(response.headers.get("www-authenticate")).toBeNull();
    expect(log).toHaveBeenCalledOnce();
    log.mockRestore();
  });

  test("a handler that reads the caller doesn't type-check under noAuth", () => {
    const table: RouteTable = {
      // @ts-expect-error: `userId` needs a caller, which noAuth routes don't have.
      noAuth: [["GET", "/oops", userId]],
      read: [],
      readWrite: [],
    };
    expect(table.noAuth).toHaveLength(1);
  });
});
