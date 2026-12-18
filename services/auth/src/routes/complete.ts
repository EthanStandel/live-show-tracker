import type { Context } from "hono";
import type { Scope } from "@live-show-tracker/auth";
import type { AuthDeps } from "../deps.ts";
import {
  endAuthorizationRequest,
  type PendingRequest,
} from "../grants/authorization-requests.ts";
import { issueAuthorizationCode } from "../grants/codes.ts";
import {
  authorizationError,
  clientRedirectUrl,
  type OAuthErrorCode,
} from "../oauth/responses.ts";

/** 302 after a GET (Google's callback); 303 after the consent form's POST. */
type RedirectStatus = 302 | 303;

/** End the request and send the browser back to the client with a code. */
export async function redirectWithCode(
  deps: AuthDeps,
  c: Context,
  pending: PendingRequest,
  userId: number,
  scopes: Scope[],
  status: RedirectStatus,
): Promise<Response> {
  const code = await issueAuthorizationCode(
    deps,
    pending.request,
    userId,
    scopes,
  );
  await endAuthorizationRequest(deps, c, pending.request.id);
  return c.redirect(
    clientRedirectUrl(
      pending.request.redirectUri,
      deps.config.issuer,
      pending.request.state,
      { code },
    ),
    status,
  );
}

/** End the request and send the browser back to the client with an error. */
export async function redirectWithError(
  deps: AuthDeps,
  c: Context,
  pending: PendingRequest,
  error: OAuthErrorCode,
  description: string,
  status: RedirectStatus,
): Promise<Response> {
  await endAuthorizationRequest(deps, c, pending.request.id);
  return c.redirect(
    clientRedirectUrl(
      pending.request.redirectUri,
      deps.config.issuer,
      pending.request.state,
      authorizationError(error, description),
    ),
    status,
  );
}
