import {
  oauthAuthorizationCodes,
  oauthGrants,
  type OAuthAuthorizationRequest,
} from "@live-show-tracker/db";
import type { Scope } from "@live-show-tracker/auth";
import type { AuthDeps } from "../deps.ts";
import { after, Lifetime } from "../lifetimes.ts";
import { hashSecret, newSecret } from "../oauth/secrets.ts";

/**
 * Complete an authorization: create its grant (user, client, resource, the scopes the
 * user approved) and a one-time code for it. Returns the code; only its hash is kept.
 */
export async function issueAuthorizationCode(
  deps: AuthDeps,
  request: OAuthAuthorizationRequest,
  userId: number,
  scopes: Scope[],
): Promise<string> {
  const code = newSecret("authorizationCode");
  const now = deps.now();
  await deps.db.transaction(async (tx) => {
    const [grant] = await tx
      .insert(oauthGrants)
      .values({
        clientId: request.clientId,
        userId,
        resource: request.resource,
        scopes,
        createdAt: now,
      })
      .returning({ id: oauthGrants.id });
    await tx.insert(oauthAuthorizationCodes).values({
      codeHash: hashSecret(code),
      grantId: grant!.id,
      redirectUri: request.redirectUri,
      codeChallenge: request.codeChallenge,
      expiresAt: after(now, Lifetime.authorizationCode),
      createdAt: now,
    });
  });
  return code;
}
