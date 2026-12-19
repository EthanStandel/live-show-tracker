import {
  coversScopes,
  formatScopes,
  IntrospectionError,
  type Scope,
} from "@live-show-tracker/auth";
import type { MiddlewareHandler } from "hono";
import type { ApiConfig } from "../config.ts";
import type { AuthenticatedEnv } from "../deps.ts";
import {
  protectedResource,
  resourceMetadataUrl,
} from "./protected-resource.ts";

/**
 * Let a request through only with an access token that holds every scope in `scopes`,
 * and put who it acts for in `c.get("caller")`. Otherwise (RFC 6750 §3):
 * - no token, or one that's expired, revoked or for another resource: 401, pointing
 *   the host to the metadata document that starts sign-in;
 * - a valid token without the scopes: 403, naming the scopes to ask the user for;
 * - the auth service can't answer: 503, so hosts don't discard a token that may be good.
 *
 * Tokens are read from the Authorization header only, never the query string.
 */
export function requireScopes(
  scopes: readonly Scope[],
): MiddlewareHandler<AuthenticatedEnv> {
  return async (c, next) => {
    const { config, checkAccessToken } = c.get("deps");

    const token = bearerToken(c.req.header("authorization"));
    if (token === undefined) {
      // No error code: RFC 6750 §3.1 leaves it out when no token was sent.
      return c.json(
        { error: "unauthorized", error_description: "Sign in to use this." },
        401,
        { "WWW-Authenticate": bearerChallenge(config) },
      );
    }

    let check;
    try {
      check = await checkAccessToken(token, protectedResource(config));
    } catch (error) {
      if (!(error instanceof IntrospectionError)) throw error;
      console.error("access token check failed:", error);
      return c.json(
        {
          error: "temporarily_unavailable",
          error_description: "Sign-in can't be checked right now. Try again.",
        },
        503,
      );
    }

    if (!check.active) {
      const error = {
        error: "invalid_token",
        error_description: "The access token is expired, revoked or not valid.",
      };
      return c.json(error, 401, {
        "WWW-Authenticate": bearerChallenge(config, error),
      });
    }
    if (!coversScopes(check.scopes, scopes)) {
      const error = {
        error: "insufficient_scope",
        error_description: "The user hasn't allowed this.",
      };
      return c.json(error, 403, {
        "WWW-Authenticate": bearerChallenge(config, {
          ...error,
          scope: formatScopes(scopes),
        }),
      });
    }

    c.set("caller", check);
    await next();
  };
}

/** The token in an `Authorization: Bearer …` header (the scheme is case-insensitive). */
function bearerToken(header: string | undefined): string | undefined {
  return /^Bearer +(\S+) *$/i.exec(header ?? "")?.[1];
}

/**
 * A `WWW-Authenticate` value. The 401s deliberately pass no `scope`: hosts request
 * exactly the scopes a challenge names, so a read-only route (`/mcp` is one) would get
 * them a token that can never write. Without it they use the metadata document's
 * `scopes_supported`, and the user chooses on the consent page.
 */
function bearerChallenge(
  config: ApiConfig,
  params: Record<string, string> = {},
): string {
  return `Bearer ${Object.entries({
    ...params,
    resource_metadata: resourceMetadataUrl(config),
  })
    .map(([name, value]) => `${name}="${value}"`)
    .join(", ")}`;
}
