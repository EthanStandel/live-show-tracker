import { z } from "zod";
import {
  oauthClients,
  type OAuthClientAuthMethod,
} from "@live-show-tracker/db";
import type { AuthDeps } from "../deps.ts";
import { epochSeconds } from "../lifetimes.ts";
import { isAllowedRedirectUri } from "../oauth/redirect-uris.ts";
import { hashSecret, newClientId, newSecret } from "../oauth/secrets.ts";

/**
 * Dynamic Client Registration (RFC 7591). Fields this server doesn't use are ignored;
 * the response echoes what was accepted.
 *
 * Kept because the Gemini app requires it (it looks for `registration_endpoint`).
 * The MCP spec deprecated DCR on 2026-07-28 in favour of Client ID Metadata Documents
 * but keeps it for at least 12 months. Clients entered by hand (a client ID and secret
 * in configuration, as Gemini Enterprise wants) aren't supported.
 */

const AUTH_METHODS: readonly OAuthClientAuthMethod[] = [
  "none",
  "client_secret_basic",
  "client_secret_post",
];
const GRANT_TYPES = ["authorization_code", "refresh_token"];

const requestSchema = z.object({
  redirect_uris: z.array(z.string()).min(1),
  token_endpoint_auth_method: z.string().optional(),
  grant_types: z.array(z.string()).optional(),
  response_types: z.array(z.string()).optional(),
  client_name: z.string().max(200).optional(),
});

export type RegistrationResult =
  | { ok: true; response: Record<string, unknown> }
  | {
      ok: false;
      error: "invalid_redirect_uri" | "invalid_client_metadata";
      description: string;
    };

export async function registerClient(
  deps: AuthDeps,
  body: unknown,
): Promise<RegistrationResult> {
  const parsed = requestSchema.safeParse(body);
  if (!parsed.success) {
    const redirectProblem = parsed.error.issues.some(
      (issue) => issue.path[0] === "redirect_uris",
    );
    return redirectProblem
      ? {
          ok: false,
          error: "invalid_redirect_uri",
          description: "redirect_uris must be a non-empty list of URLs.",
        }
      : {
          ok: false,
          error: "invalid_client_metadata",
          description: "The registration request isn't valid.",
        };
  }
  const request = parsed.data;

  if (!request.redirect_uris.every(isAllowedRedirectUri)) {
    return {
      ok: false,
      error: "invalid_redirect_uri",
      description:
        "Redirect URIs must be https, or http on a loopback host, with no fragment.",
    };
  }
  // RFC 7591 §2: the default is client_secret_basic.
  const method = (request.token_endpoint_auth_method ??
    "client_secret_basic") as OAuthClientAuthMethod;
  if (!AUTH_METHODS.includes(method)) {
    return {
      ok: false,
      error: "invalid_client_metadata",
      description: `token_endpoint_auth_method must be one of ${AUTH_METHODS.join(", ")}.`,
    };
  }
  if (request.grant_types?.some((type) => !GRANT_TYPES.includes(type))) {
    return {
      ok: false,
      error: "invalid_client_metadata",
      description: `grant_types may only include ${GRANT_TYPES.join(", ")}.`,
    };
  }
  if (request.response_types?.some((type) => type !== "code")) {
    return {
      ok: false,
      error: "invalid_client_metadata",
      description: "response_types may only include code.",
    };
  }

  const clientId = newClientId();
  const secret = method === "none" ? undefined : newSecret("clientSecret");
  const [client] = await deps.db
    .insert(oauthClients)
    .values({
      clientId,
      kind: "dynamic",
      name: request.client_name ?? null,
      redirectUris: request.redirect_uris,
      tokenEndpointAuthMethod: method,
      secretHash: secret === undefined ? null : hashSecret(secret),
      createdAt: deps.now(),
    })
    .returning();

  return {
    ok: true,
    response: {
      client_id: clientId,
      client_id_issued_at: epochSeconds(client!.createdAt),
      ...(secret === undefined
        ? {}
        : { client_secret: secret, client_secret_expires_at: 0 }),
      client_name: request.client_name,
      redirect_uris: request.redirect_uris,
      grant_types: GRANT_TYPES,
      response_types: ["code"],
      token_endpoint_auth_method: method,
    },
  };
}
