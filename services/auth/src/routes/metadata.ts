import { SCOPES } from "@live-show-tracker/auth";
import type { AuthHandler } from "../deps.ts";

const CLIENT_AUTH_METHODS = [
  "none",
  "client_secret_basic",
  "client_secret_post",
];

/**
 * This server's metadata document (RFC 8414). Chat hosts decide how to connect from
 * it, so some fields matter more than they look:
 * - Claude uses a Client ID Metadata Document only if it sees
 *   `client_id_metadata_document_supported` and `none` among the token endpoint auth
 *   methods; otherwise it falls back to DCR.
 * - ChatGPT enforces `iss` on the redirect once
 *   `authorization_response_iss_parameter_supported` is advertised.
 * - The Gemini app needs `registration_endpoint` (DCR).
 */
export function authorizationServerMetadata(issuer: string) {
  return {
    issuer,
    authorization_endpoint: `${issuer}/authorize`,
    token_endpoint: `${issuer}/token`,
    registration_endpoint: `${issuer}/register`,
    revocation_endpoint: `${issuer}/revoke`,
    introspection_endpoint: `${issuer}/introspect`,
    response_types_supported: ["code"],
    response_modes_supported: ["query"],
    grant_types_supported: ["authorization_code", "refresh_token"],
    code_challenge_methods_supported: ["S256"],
    token_endpoint_auth_methods_supported: CLIENT_AUTH_METHODS,
    revocation_endpoint_auth_methods_supported: CLIENT_AUTH_METHODS,
    introspection_endpoint_auth_methods_supported: ["client_secret_basic"],
    // Refresh tokens are always issued, so `offline_access` isn't offered.
    scopes_supported: [...SCOPES],
    client_id_metadata_document_supported: true,
    authorization_response_iss_parameter_supported: true,
  };
}

/**
 * `GET /.well-known/oauth-authorization-server`. The issuer has no path, so this is
 * the only address; OpenID Connect discovery (`/.well-known/openid-configuration`) is
 * deliberately not served.
 */
export const metadata: AuthHandler = (c) =>
  c.json(authorizationServerMetadata(c.get("deps").config.issuer), 200, {
    "Cache-Control": "public, max-age=3600",
  });
