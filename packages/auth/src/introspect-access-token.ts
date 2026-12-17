// BACKLOG-001 (README, Backlog): this file and what `index.ts` exports are a library
// the API/MCP server imports, not part of the auth service. When the workspaces split
// into `apps/` and `packages/`, they move out of the auth app into a library package
// of their own, so the auth workspace splits in two.
import { z } from "zod";
import type { IntrospectionConfig } from "./introspection-config.ts";
import { canonicalResource } from "./oauth/resources.ts";
import { isScope, sortScopes, type Scope } from "./oauth/scopes.ts";

/** What an access token lets its bearer do, once checked. */
export type AccessTokenCheck =
  | {
      active: true;
      /** The `users.id` the token acts for. */
      userId: number;
      /** The chat host the token was issued to. */
      clientId: string;
      scopes: Scope[];
      expiresAt: Date;
    }
  | {
      active: false;
      /**
       * `inactive`: unknown, expired or revoked (answer 401).
       * `wrong_resource`: valid, but issued for another service (also 401).
       */
      reason: "inactive" | "wrong_resource";
    };

export type IntrospectOptions = {
  /** Default: the global `fetch`. */
  fetch?: (input: string, init: RequestInit) => Promise<Response>;
};

/**
 * The auth service couldn't give an answer: it's unreachable, refused our
 * credentials, or answered something unexpected. Distinct from an inactive token, so
 * the API can answer 503 rather than 401.
 */
export class IntrospectionError extends Error {
  override name = "IntrospectionError";
}

const answerSchema = z.discriminatedUnion("active", [
  z.object({ active: z.literal(false) }),
  z.object({
    active: z.literal(true),
    sub: z.string().regex(/^\d+$/),
    client_id: z.string(),
    aud: z.string(),
    scope: z.string(),
    exp: z.number(),
  }),
]);

/**
 * Check an access token with the auth service, for the API/MCP server. Every call
 * asks the auth service (no caching), so a revoked token stops working at once.
 *
 * `resource` is the caller's own URL as registered in the auth service's
 * `AUTH_RESOURCES`; a token issued for any other resource is refused, so a token
 * meant for one service can't be replayed against another.
 *
 * `config` comes from `loadIntrospectionConfig()`, once, at the caller's startup.
 */
export async function introspectAccessToken(
  token: string,
  resource: string,
  config: IntrospectionConfig,
  options: IntrospectOptions = {},
): Promise<AccessTokenCheck> {
  const { issuer, clientId, secret } = config;
  const expectedResource = canonicalResource(resource);
  if (expectedResource === undefined) {
    throw new IntrospectionError(`"${resource}" isn't a resource URL`);
  }

  // RFC 6749 §2.3.1: each part is form-urlencoded before Basic encoding.
  const credentials = Buffer.from(
    `${formEncode(clientId)}:${formEncode(secret)}`,
  ).toString("base64");
  let response: Response;
  try {
    response = await (options.fetch ?? fetch)(
      new URL("/introspect", issuer).href,
      {
        method: "POST",
        headers: {
          Authorization: `Basic ${credentials}`,
          "Content-Type": "application/x-www-form-urlencoded",
          Accept: "application/json",
        },
        body: new URLSearchParams({ token }).toString(),
      },
    );
  } catch (error) {
    throw new IntrospectionError("the auth service is unreachable", {
      cause: error,
    });
  }
  if (response.status !== 200) {
    throw new IntrospectionError(
      `the auth service answered ${response.status} to introspection`,
    );
  }

  const parsed = answerSchema.safeParse(
    await response.json().catch(() => null),
  );
  if (!parsed.success) {
    throw new IntrospectionError("the auth service's answer wasn't understood");
  }
  const answer = parsed.data;
  if (!answer.active) return { active: false, reason: "inactive" };
  if (answer.aud !== expectedResource) {
    return { active: false, reason: "wrong_resource" };
  }
  return {
    active: true,
    userId: Number(answer.sub),
    clientId: answer.client_id,
    scopes: sortScopes(answer.scope.split(" ").filter(isScope)),
    expiresAt: new Date(answer.exp * 1000),
  };
}

function formEncode(value: string): string {
  return encodeURIComponent(value).replace(/%20/g, "+");
}
