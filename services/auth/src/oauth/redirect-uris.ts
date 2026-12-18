import { isLocalHost } from "@live-show-tracker/auth";

/**
 * Whether a client may register this redirect URI: an absolute `https:` URL, or
 * `http:` on a loopback host (native apps and CLIs, RFC 8252), with no fragment.
 * Redirects are later matched against the registered list exactly, as strings.
 *
 * Exact matching includes the port, so a client that registers a port-less loopback
 * URI and then uses any port (RFC 8252 allows it; Claude Code's metadata document
 * does this) isn't supported yet.
 */
export function isAllowedRedirectUri(value: string): boolean {
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    return false;
  }
  if (value.includes("#")) return false;
  if (url.username !== "" || url.password !== "") return false;
  return (
    url.protocol === "https:" || (url.protocol === "http:" && isLocalHost(url))
  );
}
