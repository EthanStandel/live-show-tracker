import { eq } from "drizzle-orm";
import {
  oauthAccessTokens,
  oauthGrants,
  oauthRefreshTokens,
} from "@live-show-tracker/db";
import { authenticateClient } from "../clients/clients.ts";
import type { AuthHandler } from "../deps.ts";
import { revokeGrant } from "../grants/tokens.ts";
import { jsonError, NO_STORE } from "../oauth/responses.ts";
import { hashSecret, isSecretOfKind } from "../oauth/secrets.ts";
import { formFields } from "./form.ts";

/**
 * `POST /revoke` (RFC 7009), which chat hosts call when a user disconnects. An access
 * token is revoked by itself; a refresh token revokes its whole grant, with every
 * access token issued under it. Only the client a token was issued to can revoke it.
 * The answer is 200 whatever happened (unknown, someone else's, already revoked), so
 * it reveals nothing about tokens; the token's prefix says which kind it is, so
 * `token_type_hint` isn't needed.
 */
export const revoke: AuthHandler = async (c) => {
  const deps = c.get("deps");
  const body = await formFields(c);
  const auth = await authenticateClient(
    deps.db,
    c.req.header("authorization"),
    body,
  );
  if (!auth.ok) {
    return jsonError(c, auth.error, auth.description, {
      basicChallenge: auth.basicChallenge,
    });
  }
  const token = body.token;
  if (token === undefined || token === "") {
    return jsonError(c, "invalid_request", "token is required.");
  }

  const now = deps.now();
  if (isSecretOfKind(token, "accessToken")) {
    const [row] = await deps.db
      .select({ id: oauthAccessTokens.id, clientId: oauthGrants.clientId })
      .from(oauthAccessTokens)
      .innerJoin(oauthGrants, eq(oauthGrants.id, oauthAccessTokens.grantId))
      .where(eq(oauthAccessTokens.tokenHash, hashSecret(token)));
    if (row?.clientId === auth.client.id) {
      await deps.db
        .update(oauthAccessTokens)
        .set({ revokedAt: now })
        .where(eq(oauthAccessTokens.id, row.id));
    }
  } else if (isSecretOfKind(token, "refreshToken")) {
    const [row] = await deps.db
      .select({ grantId: oauthGrants.id, clientId: oauthGrants.clientId })
      .from(oauthRefreshTokens)
      .innerJoin(oauthGrants, eq(oauthGrants.id, oauthRefreshTokens.grantId))
      .where(eq(oauthRefreshTokens.tokenHash, hashSecret(token)));
    if (row?.clientId === auth.client.id) {
      await revokeGrant(deps.db, row.grantId, now);
    }
  }
  return c.body(null, 200, NO_STORE);
};
