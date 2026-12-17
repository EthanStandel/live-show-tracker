/**
 * Resource indicators (RFC 8707): the URL of the service a token is for, such as the
 * future API/MCP server. Every token is bound to exactly one.
 */

/**
 * The canonical form of a resource URL, or undefined if it isn't one: an absolute
 * `http(s)` URL with no fragment. Scheme and host are lowercased (by URL parsing), and
 * a bare `/` path is dropped, so `https://API.example/` and `https://api.example`
 * name the same resource. Any other path is kept as written.
 */
export function canonicalResource(value: string): string | undefined {
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    return undefined;
  }
  if (url.protocol !== "https:" && url.protocol !== "http:") return undefined;
  if (url.hash !== "" || value.includes("#")) return undefined;
  if (url.username !== "" || url.password !== "") return undefined;
  const href = url.href;
  return url.pathname === "/" && url.search === "" ? href.slice(0, -1) : href;
}

export type ResourceChoice =
  | { ok: true; resource: string }
  | { ok: false; error: "invalid_target"; description: string };

/**
 * The resource a request is for. A request that names none gets the first allowed
 * resource (some hosts don't send `resource`); one that names a resource not on the
 * allowlist is refused with `invalid_target`. `allowed` holds canonical URLs.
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
