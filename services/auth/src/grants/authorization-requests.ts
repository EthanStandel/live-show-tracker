import { randomBytes } from "node:crypto";
import { and, eq, gt } from "drizzle-orm";
import {
  oauthAuthorizationRequests,
  oauthClients,
  type OAuthAuthorizationRequest,
  type OAuthClient,
  type DatabaseClient,
} from "@live-show-tracker/db";
import type { Context } from "hono";
import { deleteCookie, getCookie, setCookie } from "hono/cookie";
import type { Scope } from "@live-show-tracker/auth";
import type { AuthDeps } from "../deps.ts";
import type { SignInSecrets } from "../sign-in-provider.ts";
import { after, Lifetime } from "../lifetimes.ts";
import { hashSecret, newSecret } from "../oauth/secrets.ts";

/**
 * An authorization in progress, from `/authorize` to its code. The browser keeps the
 * request's handle in a cookie, and the same handle is the `state` sent to the sign-in provider:
 * the callback and the consent form both require cookie and handle to match, which
 * ties the sign-in to the browser that started it (no login CSRF) and, with
 * `SameSite=Lax`, keeps other sites from posting the consent form.
 */

export const REQUEST_COOKIE = "lst_auth_request";

export type NewRequest = {
  client: OAuthClient;
  redirectUri: string;
  state: string | undefined;
  codeChallenge: string;
  resource: string;
  scopes: Scope[];
};

/** Store a new request; returns the secrets for the sign-in provider
 * (`state` is the request's handle). */
export async function startAuthorizationRequest(
  deps: AuthDeps,
  request: NewRequest,
): Promise<SignInSecrets> {
  const handle = newSecret("authorizationRequest");
  const secrets: SignInSecrets = {
    state: handle,
    nonce: randomBytes(32).toString("base64url"),
    codeVerifier: randomBytes(32).toString("base64url"),
  };
  const now = deps.now();
  await deps.db.insert(oauthAuthorizationRequests).values({
    handleHash: hashSecret(handle),
    clientId: request.client.id,
    redirectUri: request.redirectUri,
    state: request.state ?? null,
    codeChallenge: request.codeChallenge,
    resource: request.resource,
    scopes: request.scopes,
    googleCodeVerifier: secrets.codeVerifier,
    googleNonce: secrets.nonce,
    expiresAt: after(now, Lifetime.authorizationRequest),
    createdAt: now,
  });
  return secrets;
}

export type PendingRequest = {
  request: OAuthAuthorizationRequest;
  client: OAuthClient;
  handle: string;
};

/**
 * The unexpired request whose handle is both `handle` and this browser's cookie, with
 * its client; undefined if either is missing or they differ.
 */
export async function findPendingRequestByHandle(
  deps: AuthDeps,
  c: Context,
  handle: string | undefined,
): Promise<PendingRequest | undefined> {
  const cookie = getCookie(c, REQUEST_COOKIE);
  if (handle === undefined || cookie === undefined || cookie !== handle) {
    return undefined;
  }
  const [row] = await deps.db
    .select({ request: oauthAuthorizationRequests, client: oauthClients })
    .from(oauthAuthorizationRequests)
    .innerJoin(
      oauthClients,
      eq(oauthClients.id, oauthAuthorizationRequests.clientId),
    )
    .where(
      and(
        eq(oauthAuthorizationRequests.handleHash, hashSecret(handle)),
        gt(oauthAuthorizationRequests.expiresAt, deps.now()),
      ),
    );
  return row === undefined ? undefined : { ...row, handle };
}

export async function setRequestUser(
  db: DatabaseClient,
  requestId: number,
  userId: number,
): Promise<void> {
  await db
    .update(oauthAuthorizationRequests)
    .set({ userId })
    .where(eq(oauthAuthorizationRequests.id, requestId));
}

/** Finish with a request: delete it and its cookie. */
export async function endAuthorizationRequest(
  deps: AuthDeps,
  c: Context,
  requestId: number,
): Promise<void> {
  await deps.db
    .delete(oauthAuthorizationRequests)
    .where(eq(oauthAuthorizationRequests.id, requestId));
  deleteCookie(c, REQUEST_COOKIE, cookieOptions(deps));
}

export function setRequestCookie(
  deps: AuthDeps,
  c: Context,
  handle: string,
): void {
  setCookie(c, REQUEST_COOKIE, handle, {
    ...cookieOptions(deps),
    httpOnly: true,
    sameSite: "Lax",
    maxAge: Lifetime.authorizationRequest / 1000,
  });
}

function cookieOptions(deps: AuthDeps) {
  return { path: "/", secure: deps.config.issuer.startsWith("https://") };
}
