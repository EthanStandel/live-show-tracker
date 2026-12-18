/**
 * The body of `POST /introspect` (RFC 7662 §2.2), as the auth service sends it and
 * `introspectAccessToken` reads it. Shared so the two sides can't drift apart.
 */
export type IntrospectionResponse = InactiveIntrospection | ActiveIntrospection;

/** Unknown, expired or revoked tokens, and every refresh token: nothing more is said. */
export type InactiveIntrospection = { active: false };

/** An access token that is unexpired and neither it nor its grant is revoked. */
export type ActiveIntrospection = {
  active: true;
  /** The `users.id` the token acts for, as a string. */
  sub: string;
  /** The chat host's public client ID. */
  client_id: string;
  /** The resource the token was issued for, in canonical form. */
  aud: string;
  /** Space-separated scopes, in canonical order. */
  scope: string;
  /** Expiry, in seconds since the epoch. */
  exp: number;
  /** Issue time, in seconds since the epoch. */
  iat: number;
  iss: string;
  token_type: "Bearer";
};
