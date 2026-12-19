import { SCOPES } from "@live-show-tracker/auth";
import {
  protectedResource,
  RESOURCE_METADATA_PATHS,
} from "../auth/protected-resource.ts";
import type { ApiHandler } from "../deps.ts";

/**
 * The protected resource metadata document (RFC 9728), which tells a chat host where to
 * sign its user in. The auth service can be on another domain: hosts follow
 * `authorization_servers` to it, and compare that URL exactly with its `issuer`.
 */
const protectedResourceMetadata: ApiHandler = (c) => {
  const { config } = c.get("deps");
  return c.json(
    {
      resource: protectedResource(config),
      authorization_servers: [config.authService.issuer],
      scopes_supported: SCOPES,
      bearer_methods_supported: ["header"],
    },
    200,
    { "Cache-Control": "public, max-age=3600" },
  );
};

export const protectedResourceMetadataRoute = [
  "GET",
  RESOURCE_METADATA_PATHS,
  protectedResourceMetadata,
] as const;
