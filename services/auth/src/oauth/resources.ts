import { canonicalResource } from "@live-show-tracker/auth";

export type ResourceChoice =
  | { ok: true; resource: string }
  | { ok: false; error: "invalid_target"; description: string };

/**
 * The resource a request is for. A request that names none gets the first allowed
 * resource: the MCP spec says hosts send `resource`, but the Gemini app doesn't
 * document doing so. One that names a resource not on the allowlist is refused with
 * `invalid_target`. `allowed` holds canonical URLs (`AUTH_RESOURCES`).
 */
export function chooseResource(
  requested: string | undefined,
  allowed: readonly [string, ...string[]],
): ResourceChoice {
  if (requested === undefined || requested === "") {
    return { ok: true, resource: allowed[0] };
  }
  const canonical = canonicalResource(requested);
  if (canonical === undefined || !allowed.includes(canonical)) {
    return {
      ok: false,
      error: "invalid_target",
      description: "Tokens can't be issued for that resource.",
    };
  }
  return { ok: true, resource: canonical };
}
