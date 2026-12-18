import { requestedScopes } from "@live-show-tracker/auth";
import { clientForAuthorization } from "../clients/clients.ts";
import type { AuthHandler } from "../deps.ts";
import {
  setRequestCookie,
  startAuthorizationRequest,
} from "../grants/authorization-requests.ts";
import { isCodeChallenge } from "../oauth/pkce.ts";
import { chooseResource } from "../oauth/resources.ts";
import {
  authorizationError,
  clientRedirectUrl,
  type OAuthErrorCode,
} from "../oauth/responses.ts";
import { errorPage } from "../pages/error.ts";

const SINGLE_PARAMS = [
  "response_type",
  "client_id",
  "redirect_uri",
  "state",
  "code_challenge",
  "code_challenge_method",
  "scope",
  "resource",
];

/**
 * `GET /authorize`: check the request, then send the browser to the sign-in provider (Google).
 *
 * The client and its redirect URI are checked first, and a problem with either is
 * shown here: redirecting to a URI that isn't proven to be the client's would hand an
 * attacker the response. Every later problem goes back to the client as an error
 * redirect, carrying `state` and `iss`.
 */
export const authorize: AuthHandler = async (c) => {
  const deps = c.get("deps");
  const query = c.req.queries();
  const repeated = SINGLE_PARAMS.find((name) => (query[name]?.length ?? 0) > 1);
  if (repeated !== undefined) {
    return errorPage(c, `The request repeats the "${repeated}" parameter.`);
  }
  const param = (name: string) => query[name]?.[0];

  const clientId = param("client_id");
  if (clientId === undefined || clientId === "") {
    return errorPage(c, "The request doesn't say which app is asking.");
  }
  const lookup = await clientForAuthorization(deps, clientId);
  if (!lookup.ok) {
    return errorPage(c, lookup.reason, lookup.transient ? 503 : 400);
  }
  const client = lookup.client;

  // Exact match. A client that registered one URI may leave it out (RFC 6749 §3.1.2.3).
  const redirectUri =
    param("redirect_uri") ??
    (client.redirectUris.length === 1 ? client.redirectUris[0] : undefined);
  if (redirectUri === undefined || !client.redirectUris.includes(redirectUri)) {
    return errorPage(c, "The app's redirect URI isn't one it registered.");
  }

  const state = param("state");
  const fail = (error: OAuthErrorCode, description: string) =>
    c.redirect(
      clientRedirectUrl(
        redirectUri,
        deps.config.issuer,
        state,
        authorizationError(error, description),
      ),
      302,
    );

  if (param("response_type") !== "code") {
    return fail(
      "unsupported_response_type",
      "Only the code response type is supported.",
    );
  }
  const codeChallenge = param("code_challenge");
  if (codeChallenge === undefined || !isCodeChallenge(codeChallenge)) {
    return fail("invalid_request", "A PKCE code_challenge is required.");
  }
  if (param("code_challenge_method") !== "S256") {
    return fail("invalid_request", "code_challenge_method must be S256.");
  }
  const resource = chooseResource(param("resource"), deps.config.resources);
  if (!resource.ok) return fail(resource.error, resource.description);

  const secrets = await startAuthorizationRequest(deps, {
    client,
    redirectUri,
    state,
    codeChallenge,
    resource: resource.resource,
    scopes: requestedScopes(param("scope")),
  });
  setRequestCookie(deps, c, secrets.state);
  return c.redirect((await deps.signIn.authorizationUrl(secrets)).href, 302);
};
