import { and, eq, isNull } from "drizzle-orm";
import {
  canonicalResource,
  coversScopes,
  formatScopes,
  isScope,
  sortScopes,
  type Scope,
} from "@live-show-tracker/auth";
import {
  oauthAccessTokens,
  oauthAuthorizationCodes,
  oauthClients,
  oauthGrants,
  oauthRefreshTokens,
  type OAuthClient,
  type OAuthGrant,
  type DatabaseClient,
} from "@live-show-tracker/db";
import type { AuthDeps } from "../deps.ts";
import { after, Lifetime } from "../lifetimes.ts";
import { verifyPkce } from "../oauth/pkce.ts";
import type { OAuthErrorCode } from "../oauth/responses.ts";
import { hashSecret, isSecretOfKind, newSecret } from "../oauth/secrets.ts";

export type TokenResponse = {
  access_token: string;
  token_type: "Bearer";
  expires_in: number;
  /** Left out when a confidential client keeps the refresh token it has. */
  refresh_token?: string;
  scope: string;
};

export type TokenResult =
  | { ok: true; response: TokenResponse }
  | { ok: false; error: OAuthErrorCode; description: string };

const refuse = (error: OAuthErrorCode, description: string) =>
  ({ ok: false, error, description }) as const;

const badGrant = () =>
  refuse(
    "invalid_grant",
    "The code or token is invalid, expired, revoked or for another client.",
  );

/** Revoke a grant: every code, access token and refresh token issued under it. */
export async function revokeGrant(
  db: DatabaseClient,
  grantId: number,
  now: Date,
): Promise<void> {
  await db
    .update(oauthGrants)
    .set({ revokedAt: now })
    .where(and(eq(oauthGrants.id, grantId), isNull(oauthGrants.revokedAt)));
}

/**
 * `grant_type=authorization_code`. Everything is checked before the code is spent, so
 * a wrong verifier or another client can't burn a code the real client still needs.
 * A code that was already used is treated as stolen: the tokens issued from it are
 * revoked (OAuth 2.1 §4.1.3). Spending is a conditional update, so two concurrent
 * exchanges can't both succeed.
 */
export async function exchangeCode(
  deps: AuthDeps,
  client: OAuthClient,
  params: {
    code: string | undefined;
    codeVerifier: string | undefined;
    redirectUri: string | undefined;
    resource: string | undefined;
  },
): Promise<TokenResult> {
  const { code, codeVerifier } = params;
  if (code === undefined || codeVerifier === undefined) {
    return refuse("invalid_request", "code and code_verifier are required.");
  }
  if (!isSecretOfKind(code, "authorizationCode")) return badGrant();

  const [row] = await deps.db
    .select({ code: oauthAuthorizationCodes, grant: oauthGrants })
    .from(oauthAuthorizationCodes)
    .innerJoin(oauthGrants, eq(oauthGrants.id, oauthAuthorizationCodes.grantId))
    .where(eq(oauthAuthorizationCodes.codeHash, hashSecret(code)));
  if (row === undefined) return badGrant();

  const now = deps.now();
  if (row.grant.clientId !== client.id) return badGrant();
  if (row.code.usedAt !== null) {
    await revokeGrant(deps.db, row.grant.id, now);
    return badGrant();
  }
  if (row.code.expiresAt <= now || row.grant.revokedAt !== null) {
    return badGrant();
  }
  if (params.redirectUri !== row.code.redirectUri) {
    return refuse("invalid_grant", "redirect_uri doesn't match the request.");
  }
  if (!verifyPkce(codeVerifier, row.code.codeChallenge)) {
    return refuse("invalid_grant", "The PKCE code_verifier is wrong.");
  }
  const resourceProblem = checkResource(params.resource, row.grant);
  if (resourceProblem) return resourceProblem;

  const scopes = sortScopes(row.grant.scopes);
  return deps.db.transaction(async (tx) => {
    const spent = await tx
      .update(oauthAuthorizationCodes)
      .set({ usedAt: now })
      .where(
        and(
          eq(oauthAuthorizationCodes.id, row.code.id),
          isNull(oauthAuthorizationCodes.usedAt),
        ),
      )
      .returning({ id: oauthAuthorizationCodes.id });
    if (spent.length === 0) {
      await revokeGrant(tx, row.grant.id, now);
      return badGrant();
    }
    const accessToken = await insertAccessToken(tx, row.grant.id, scopes, now);
    const refreshToken = await insertRefreshToken(tx, row.grant.id, now);
    await markIssued(tx, client.id, now);
    return {
      ok: true,
      response: tokenResponse(accessToken, scopes, refreshToken),
    } as const;
  });
}

/**
 * `grant_type=refresh_token`. Public clients get a new refresh token each time, and
 * presenting a rotated one again revokes the whole grant (it was copied). Confidential
 * clients keep theirs and its 30 days start again; the response leaves
 * `refresh_token` out because only its hash is stored. A narrower `scope` applies to
 * the new access token only.
 */
export async function refreshTokens(
  deps: AuthDeps,
  client: OAuthClient,
  params: {
    refreshToken: string | undefined;
    scope: string | undefined;
    resource: string | undefined;
  },
): Promise<TokenResult> {
  const { refreshToken } = params;
  if (refreshToken === undefined) {
    return refuse("invalid_request", "refresh_token is required.");
  }
  if (!isSecretOfKind(refreshToken, "refreshToken")) return badGrant();

  const [row] = await deps.db
    .select({ token: oauthRefreshTokens, grant: oauthGrants })
    .from(oauthRefreshTokens)
    .innerJoin(oauthGrants, eq(oauthGrants.id, oauthRefreshTokens.grantId))
    .where(eq(oauthRefreshTokens.tokenHash, hashSecret(refreshToken)));
  if (row === undefined) return badGrant();

  const now = deps.now();
  if (row.grant.clientId !== client.id) return badGrant();
  if (row.token.rotatedAt !== null) {
    await revokeGrant(deps.db, row.grant.id, now);
    return badGrant();
  }
  if (
    row.token.revokedAt !== null ||
    row.grant.revokedAt !== null ||
    row.token.expiresAt <= now
  ) {
    return badGrant();
  }
  const resourceProblem = checkResource(params.resource, row.grant);
  if (resourceProblem) return resourceProblem;

  let scopes = sortScopes(row.grant.scopes);
  if (params.scope !== undefined && params.scope.trim() !== "") {
    const asked = params.scope.split(" ").filter(isScope);
    if (asked.length === 0 || !coversScopes(scopes, asked)) {
      return refuse(
        "invalid_scope",
        "The scope is more than the grant allows.",
      );
    }
    scopes = sortScopes(asked);
  }

  // The MCP spec requires rotation for public clients. Google's guide for its
  // Connected Apps platform asks that refresh tokens not rotate; whether that covers
  // the Gemini app is unconfirmed (Gemini CLI and Claude register as public clients).
  // If rotation breaks a real host, this is the line to revisit.
  const rotate = client.tokenEndpointAuthMethod === "none";
  return deps.db.transaction(async (tx) => {
    let newRefreshToken: string | undefined;
    if (rotate) {
      const rotated = await tx
        .update(oauthRefreshTokens)
        .set({ rotatedAt: now })
        .where(
          and(
            eq(oauthRefreshTokens.id, row.token.id),
            isNull(oauthRefreshTokens.rotatedAt),
          ),
        )
        .returning({ id: oauthRefreshTokens.id });
      if (rotated.length === 0) {
        await revokeGrant(tx, row.grant.id, now);
        return badGrant();
      }
      newRefreshToken = await insertRefreshToken(tx, row.grant.id, now);
    } else {
      await tx
        .update(oauthRefreshTokens)
        .set({ expiresAt: after(now, Lifetime.refreshToken) })
        .where(eq(oauthRefreshTokens.id, row.token.id));
    }
    const accessToken = await insertAccessToken(tx, row.grant.id, scopes, now);
    await markIssued(tx, client.id, now);
    return {
      ok: true,
      response: tokenResponse(accessToken, scopes, newRefreshToken),
    } as const;
  });
}

/** A `resource` on the token request must name the grant's resource, if present. */
function checkResource(
  resource: string | undefined,
  grant: OAuthGrant,
): TokenResult | undefined {
  if (resource === undefined || resource === "") return undefined;
  return canonicalResource(resource) === grant.resource
    ? undefined
    : refuse("invalid_target", "The resource doesn't match the grant.");
}

async function insertAccessToken(
  db: DatabaseClient,
  grantId: number,
  scopes: Scope[],
  now: Date,
): Promise<string> {
  const token = newSecret("accessToken");
  await db.insert(oauthAccessTokens).values({
    tokenHash: hashSecret(token),
    grantId,
    scopes,
    expiresAt: after(now, Lifetime.accessToken),
    createdAt: now,
  });
  return token;
}

async function insertRefreshToken(
  db: DatabaseClient,
  grantId: number,
  now: Date,
): Promise<string> {
  const token = newSecret("refreshToken");
  await db.insert(oauthRefreshTokens).values({
    tokenHash: hashSecret(token),
    grantId,
    expiresAt: after(now, Lifetime.refreshToken),
    createdAt: now,
  });
  return token;
}

/** Record that the client received a token (unused-client cleanup reads it). */
async function markIssued(
  db: DatabaseClient,
  clientId: number,
  now: Date,
): Promise<void> {
  await db
    .update(oauthClients)
    .set({ lastIssuedAt: now })
    .where(eq(oauthClients.id, clientId));
}

function tokenResponse(
  accessToken: string,
  scopes: Scope[],
  refreshToken: string | undefined,
): TokenResponse {
  return {
    access_token: accessToken,
    token_type: "Bearer",
    expires_in: Lifetime.accessToken / 1000,
    ...(refreshToken === undefined ? {} : { refresh_token: refreshToken }),
    scope: formatScopes(scopes),
  };
}
