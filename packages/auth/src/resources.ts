/**
 * Resource indicators (RFC 8707): the URL of the service a token is for, such as the
 * future API/MCP server. Every token is bound to exactly one, so a token issued for
 * one service can't be replayed against another.
 */

/**
 * The canonical form of a resource URL, or undefined if it isn't one: an absolute
 * `http(s)` URL with no fragment. Scheme and host are lowercased (by URL parsing), and
 * a bare `/` path is dropped, so `https://API.example/` and `https://api.example`
 * name the same resource. Any other path is kept as written.
 *
 * The auth service stores resources in this form and the introspection client
 * compares against it, so both sides must use this one function.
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
