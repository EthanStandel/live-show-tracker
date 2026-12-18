import { sortScopes } from "@live-show-tracker/auth";
import type { AuthHandler } from "../deps.ts";
import {
  findPendingRequestByHandle,
  setRequestUser,
} from "../grants/authorization-requests.ts";
import { consentPage } from "../pages/consent.ts";
import { errorPage } from "../pages/error.ts";
import type { SignInIdentity } from "../sign-in-provider.ts";
import { findOrCreateUser } from "../users.ts";
import { redirectWithError } from "./complete.ts";

export const GOOGLE_CALLBACK_PATH = "/callback/google";

/**
 * `GET /callback/google`: Google sends the browser back here. The `state` must be the
 * handle in this browser's cookie. Then: only a verified email is accepted, the user
 * is found or created, and the consent page is shown. It is shown on every
 * authorization: approvals aren't remembered, so connecting again is how a user
 * changes what a client may do.
 */
export const googleCallback: AuthHandler = async (c) => {
  const deps = c.get("deps");
  const pending = await findPendingRequestByHandle(
    deps,
    c,
    c.req.query("state"),
  );
  if (pending === undefined) {
    return errorPage(
      c,
      "This sign-in has expired or was started in another browser.",
    );
  }
  if (c.req.query("error") !== undefined) {
    return redirectWithError(
      deps,
      c,
      pending,
      "access_denied",
      "Google sign-in was cancelled.",
      302,
    );
  }

  // The URL Google redirected to, as registered with Google, whatever host or
  // proxy the request arrived through.
  const callbackUrl = new URL(GOOGLE_CALLBACK_PATH, deps.config.issuer);
  callbackUrl.search = new URL(c.req.url).search;
  let identity: SignInIdentity;
  try {
    identity = await deps.signIn.finishSignIn(callbackUrl, {
      state: pending.handle,
      nonce: pending.request.googleNonce,
      codeVerifier: pending.request.googleCodeVerifier,
    });
  } catch {
    return redirectWithError(
      deps,
      c,
      pending,
      "server_error",
      "Google sign-in couldn't be completed.",
      302,
    );
  }
  if (!identity.emailVerified) {
    return redirectWithError(
      deps,
      c,
      pending,
      "access_denied",
      "That Google account's email address isn't verified.",
      302,
    );
  }

  const user = await findOrCreateUser(deps.db, identity);
  await setRequestUser(deps.db, pending.request.id, user.id);
  return consentPage(c, {
    client: pending.client,
    redirectUri: pending.request.redirectUri,
    handle: pending.handle,
    scopes: sortScopes(pending.request.scopes),
    email: user.email,
  });
};
