import type { Context } from "hono";

/** Error codes this server returns (RFC 6749 §4.1.2.1 and §5.2, RFC 8707, RFC 7009). */
export type OAuthErrorCode =
  | "invalid_request"
  | "invalid_client"
  | "invalid_grant"
  | "unauthorized_client"
  | "unsupported_grant_type"
  | "unsupported_response_type"
  | "invalid_scope"
  | "invalid_target"
  | "access_denied"
  | "server_error"
  | "temporarily_unavailable"
  | "invalid_redirect_uri"
  | "invalid_client_metadata";

/** Headers on every response that carries a token or secret (RFC 6749 §5.1). */
export const NO_STORE = {
  "Cache-Control": "no-store",
  Pragma: "no-cache",
} as const;

/**
 * The URL that sends the browser back to a client, for success and error alike. It
 * always adds `iss` (RFC 9207) and the client's `state` when it sent one; building
 * every client redirect here is what keeps `iss` from being forgotten on any path.
 * `redirectUri` must already be one the client registered.
 */
export function clientRedirectUrl(
  redirectUri: string,
  issuer: string,
  state: string | null | undefined,
  params: Record<string, string | undefined>,
): string {
  const url = new URL(redirectUri);
  for (const [name, value] of Object.entries(params)) {
    if (value !== undefined) url.searchParams.set(name, value);
  }
  if (state !== null && state !== undefined)
    url.searchParams.set("state", state);
  url.searchParams.set("iss", issuer);
  return url.href;
}

/** Redirect parameters for an authorization error. */
export function authorizationError(
  error: OAuthErrorCode,
  description: string,
): Record<string, string> {
  return { error, error_description: description };
}

/**
 * A JSON error from the token, revocation, registration or introspection endpoint
 * (RFC 6749 §5.2 shape). `invalid_client` after HTTP Basic auth answers 401 with a
 * `WWW-Authenticate` challenge, as §5.2 requires.
 */
export function jsonError(
  c: Context,
  error: OAuthErrorCode,
  description: string,
  options: { status?: 400 | 401 | 403 | 503; basicChallenge?: boolean } = {},
): Response {
  const status = options.status ?? (error === "invalid_client" ? 401 : 400);
  const headers: Record<string, string> = { ...NO_STORE };
  if (options.basicChallenge) {
    headers["WWW-Authenticate"] = 'Basic realm="live-show-tracker-auth"';
  }
  return c.json({ error, error_description: description }, status, headers);
}
