import { authenticateClient } from "../clients/clients.ts";
import type { AuthHandler } from "../deps.ts";
import { exchangeCode, refreshTokens } from "../grants/tokens.ts";
import { jsonError, NO_STORE } from "../oauth/responses.ts";
import { formFields } from "./form.ts";

/** `POST /token`: the authorization code and refresh token grants. */
export const token: AuthHandler = async (c) => {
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

  const result =
    body.grant_type === "authorization_code"
      ? await exchangeCode(deps, auth.client, {
          code: body.code,
          codeVerifier: body.code_verifier,
          redirectUri: body.redirect_uri,
          resource: body.resource,
        })
      : body.grant_type === "refresh_token"
        ? await refreshTokens(deps, auth.client, {
            refreshToken: body.refresh_token,
            scope: body.scope,
            resource: body.resource,
          })
        : ({
            ok: false,
            error: "unsupported_grant_type",
            description:
              "grant_type must be authorization_code or refresh_token.",
          } as const);

  if (!result.ok) return jsonError(c, result.error, result.description);
  return c.json(result.response, 200, NO_STORE);
};
