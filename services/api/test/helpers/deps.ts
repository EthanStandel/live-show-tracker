import { IntrospectionError, type Scope } from "@live-show-tracker/auth";
import type { ApiDeps, Caller } from "../../src/deps.ts";

export const API_URL = "https://api.example";
export const ISSUER = "https://auth.example";
export const RESOURCE = `${API_URL}/mcp`;

const HOUR = 60 * 60 * 1000;

const callerWith = (scopes: Scope[]): Caller => ({
  active: true,
  userId: 7,
  clientId: "chat-host",
  scopes,
  expiresAt: new Date(Date.now() + HOUR),
});

/** The only tokens the fake auth service knows, all issued for `RESOURCE`. */
const TOKENS: Record<string, Caller> = {
  "read-token": callerWith(["shows:read"]),
  "write-token": callerWith(["shows:write"]),
  "read-write-token": callerWith(["shows:read", "shows:write"]),
};

/** Deps with a fake token check; `outage-token` makes the auth service unavailable. */
export function testDeps(): ApiDeps {
  return {
    config: {
      url: API_URL,
      port: 443,
      authService: { issuer: ISSUER, clientId: "api", secret: "api-secret" },
    },
    checkAccessToken: async (token, resource) => {
      if (token === "outage-token") throw new IntrospectionError("down");
      const caller = TOKENS[token];
      if (caller === undefined) return { active: false, reason: "inactive" };
      if (resource !== RESOURCE) {
        return { active: false, reason: "wrong_resource" };
      }
      return caller;
    },
  };
}
