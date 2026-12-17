import { eq } from "drizzle-orm";
import {
  oauthAccessTokens,
  oauthClients,
  oauthGrants,
} from "@live-show-tracker/db";
import { parseBasic } from "../clients/clients.ts";
import type { AuthHandler } from "../deps.ts";
import { epochSeconds } from "../lifetimes.ts";
import { jsonError, NO_STORE } from "../oauth/responses.ts";
import { formatScopes } from "../oauth/scopes.ts";
import { hashSecret, isSecretOfKind, secretsEqual } from "../oauth/secrets.ts";
import { formFields } from "./form.ts";

/** What introspection answers for an active access token (RFC 7662 §2.2). */
export type ActiveIntrospection = {
  active: true;
  /** The user's id, as a string. */
  sub: string;
  client_id: string;
  /** The resource the token was issued for. */
  aud: string;
  scope: string;
  exp: number;
  iat: number;
  iss: string;
  token_type: "Bearer";
};

/**
 * `POST /introspect` (RFC 7662), for our own services only: the caller authenticates
 * with HTTP Basic, as `AUTH_INTROSPECTION_CLIENT_ID` and `AUTH_INTROSPECTION_SECRET`.
 * Only access tokens are introspected. A token is active while it's unexpired and
 * neither it nor its grant is revoked; everything else, refresh tokens included,
 * answers `{ "active": false }` and nothing more.
 */
export const introspect: AuthHandler = async (c) => {
  const deps = c.get("deps");
  const caller = parseBasic(c.req.header("authorization"));
  const expected = deps.config.introspection;
  const authorized =
    caller !== undefined &&
    // Both compared every time, so timing doesn't reveal which one was wrong.
    [
      secretsEqual(caller.clientId, expected.clientId),
      secretsEqual(caller.secret, expected.secret),
    ].every(Boolean);
  if (!authorized) {
    return jsonError(
      c,
      "invalid_client",
      "Introspection is for our services.",
      {
        basicChallenge: true,
      },
    );
  }

  const token = (await formFields(c)).token;
  if (token === undefined || token === "") {
    return jsonError(c, "invalid_request", "token is required.");
  }
  const inactive = () => c.json({ active: false }, 200, NO_STORE);
  if (!isSecretOfKind(token, "accessToken")) return inactive();

  const [row] = await deps.db
    .select({
      token: oauthAccessTokens,
      grant: oauthGrants,
      clientId: oauthClients.clientId,
    })
    .from(oauthAccessTokens)
    .innerJoin(oauthGrants, eq(oauthGrants.id, oauthAccessTokens.grantId))
    .innerJoin(oauthClients, eq(oauthClients.id, oauthGrants.clientId))
    .where(eq(oauthAccessTokens.tokenHash, hashSecret(token)));
  if (
    row === undefined ||
    row.token.revokedAt !== null ||
    row.grant.revokedAt !== null ||
    row.token.expiresAt <= deps.now()
  ) {
    return inactive();
  }

  const answer: ActiveIntrospection = {
    active: true,
    sub: String(row.grant.userId),
    client_id: row.clientId,
    aud: row.grant.resource,
    scope: formatScopes(row.token.scopes),
    exp: epochSeconds(row.token.expiresAt),
    iat: epochSeconds(row.token.createdAt),
    iss: deps.config.issuer,
    token_type: "Bearer",
  };
  return c.json(answer, 200, NO_STORE);
};
