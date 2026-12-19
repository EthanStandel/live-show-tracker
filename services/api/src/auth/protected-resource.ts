import type { ApiConfig } from "../config.ts";

/**
 * Where chat hosts connect: the MCP endpoint (Streamable HTTP, which uses POST, GET and
 * DELETE on this one path).
 */
export const MCP_PATH = "/mcp";

/**
 * Where hosts look for the metadata document (RFC 9728): the well-known prefix with the
 * MCP path appended, then the bare prefix, in the order the MCP spec has them try.
 */
export const RESOURCE_METADATA_PATHS = [
  `/.well-known/oauth-protected-resource${MCP_PATH}`,
  "/.well-known/oauth-protected-resource",
] as const;

/**
 * The resource every access token must be issued for: the MCP endpoint's URL, as the
 * auth service's AUTH_RESOURCES lists it and as users enter it in their chat host.
 */
export function protectedResource(config: ApiConfig): string {
  return `${config.url}${MCP_PATH}`;
}

/** The metadata document's URL, which a 401 points hosts to. */
export function resourceMetadataUrl(config: ApiConfig): string {
  return `${config.url}${RESOURCE_METADATA_PATHS[0]}`;
}
