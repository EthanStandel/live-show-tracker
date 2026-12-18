/**
 * The scopes the auth service grants, in their canonical order. Both cover only the
 * signed-in user's own data: a token never reaches another user. Which records a user
 * may touch is for the resource server to enforce, from the token's user and scopes.
 */
export const SCOPES = ["shows:read", "shows:write"] as const;

export type Scope = (typeof SCOPES)[number];

export function isScope(value: string): value is Scope {
  return (SCOPES as readonly string[]).includes(value);
}

/**
 * The scopes a request asks for. Unknown scopes (hosts add `offline_access` or
 * `openid` on their own) are dropped rather than refused, and a request with no known
 * scope asks for all of them. The token response's `scope` tells the client what it
 * actually got.
 */
export function requestedScopes(scope: string | undefined): Scope[] {
  const named = new Set((scope ?? "").split(" ").filter(isScope));
  return named.size === 0 ? [...SCOPES] : sortScopes(named);
}

/** Known scopes from stored text, in canonical order; unknown values are dropped. */
export function sortScopes(scopes: Iterable<string>): Scope[] {
  const set = new Set(scopes);
  return SCOPES.filter((scope) => set.has(scope));
}

/** The `scope` parameter form: space-separated, in canonical order. */
export function formatScopes(scopes: Iterable<string>): string {
  return sortScopes(scopes).join(" ");
}

/** Whether every scope in `wanted` is in `held`. */
export function coversScopes(
  held: readonly string[],
  wanted: readonly string[],
): boolean {
  return wanted.every((scope) => held.includes(scope));
}
