import { z } from "zod";
import { isAllowedRedirectUri } from "../oauth/redirect-uris.ts";
import {
  DocumentTooLargeError,
  type FetchedDocument,
  UnsafeTargetError,
} from "./safe-fetch.ts";

/**
 * Client ID Metadata Documents (draft-ietf-oauth-client-id-metadata-document-03): a
 * client's ID is an HTTPS URL, and the document at that URL describes the client.
 * The MCP spec's preferred registration; ChatGPT uses it, and Claude does when the
 * server metadata advertises it (see `routes/metadata.ts`).
 */

/** Whether a client ID is a metadata document URL (rather than a DCR-issued ID). */
export function isMetadataDocumentClientId(clientId: string): boolean {
  return clientId.startsWith("https://");
}

/** What this server keeps from a valid document. */
export type ClientMetadata = {
  clientId: string;
  name: string | null;
  redirectUris: string[];
};

export type MetadataDocumentResult =
  | { ok: true; metadata: ClientMetadata }
  | { ok: false; reason: string; transient: boolean };

const documentSchema = z.object({
  client_id: z.string(),
  client_name: z.string().max(200).optional(),
  redirect_uris: z.array(z.string()).min(1),
  token_endpoint_auth_method: z.string().optional(),
  token_endpoint_auth_methods_supported: z.array(z.string()).optional(),
  grant_types: z.array(z.string()).optional(),
  response_types: z.array(z.string()).optional(),
  client_secret: z.unknown().optional(),
});

/**
 * Whether `clientId` has the form the draft requires of a metadata document URL:
 * `https:`, with a path, and no fragment, credentials or dot segments.
 */
export function isValidMetadataDocumentUrl(clientId: string): boolean {
  let url: URL;
  try {
    url = new URL(clientId);
  } catch {
    return false;
  }
  return (
    url.protocol === "https:" &&
    url.pathname !== "/" &&
    url.hash === "" &&
    !clientId.includes("#") &&
    url.username === "" &&
    url.password === "" &&
    !/\/\.\.?(\/|$)/.test(clientId.slice(url.origin.length)) &&
    url.href === clientId
  );
}

/**
 * Fetch and validate a client's metadata document. Never throws: every failure is a
 * result, `transient` when retrying later might succeed (network trouble, 5xx).
 *
 * Validation, beyond the safe fetch itself:
 * - status 200 and JSON within the size limit;
 * - the document's `client_id` equals the URL it came from, and isn't this server;
 * - at least one redirect URI, each one this server accepts;
 * - `none` is an allowed token endpoint auth method (the draft forbids shared
 *   secrets for these clients, and this server doesn't support `private_key_jwt`);
 * - `grant_types` and `response_types`, when present, include `authorization_code`
 *   and `code`.
 */
export async function loadMetadataDocument(
  clientId: string,
  issuer: string,
  fetchDocument: (url: string) => Promise<FetchedDocument>,
): Promise<MetadataDocumentResult> {
  const refuse = (reason: string, transient = false) =>
    ({ ok: false, reason, transient }) as const;

  if (!isValidMetadataDocumentUrl(clientId)) {
    return refuse("The client ID isn't a valid metadata document URL.");
  }
  if (new URL(clientId).origin === issuer) {
    return refuse("The client ID points at this server.");
  }

  let fetched: FetchedDocument;
  try {
    fetched = await fetchDocument(clientId);
  } catch (error) {
    if (error instanceof UnsafeTargetError) {
      return refuse(
        "The client's metadata document isn't on the public internet.",
      );
    }
    if (error instanceof DocumentTooLargeError) {
      return refuse("The client's metadata document is too large.");
    }
    return refuse("The client's metadata document couldn't be fetched.", true);
  }
  if (fetched.status !== 200) {
    return refuse(
      `The client's metadata document answered ${fetched.status}.`,
      fetched.status >= 500,
    );
  }

  let json: unknown;
  try {
    json = JSON.parse(fetched.body);
  } catch {
    return refuse("The client's metadata document isn't JSON.");
  }
  const parsed = documentSchema.safeParse(json);
  if (!parsed.success) {
    return refuse("The client's metadata document is missing required fields.");
  }
  const document = parsed.data;

  if (document.client_id !== clientId) {
    return refuse("The document's client_id doesn't match its URL.");
  }
  if (document.client_secret !== undefined) {
    return refuse("A metadata document must not carry a client secret.");
  }
  if (!document.redirect_uris.every(isAllowedRedirectUri)) {
    return refuse("The document lists a redirect URI this server won't use.");
  }
  const methods =
    document.token_endpoint_auth_methods_supported ??
    (document.token_endpoint_auth_method !== undefined
      ? [document.token_endpoint_auth_method]
      : ["none"]);
  if (!methods.includes("none")) {
    return refuse(
      "The client requires a token endpoint auth method this server doesn't support.",
    );
  }
  if (
    document.grant_types !== undefined &&
    !document.grant_types.includes("authorization_code")
  ) {
    return refuse("The client doesn't use the authorization code grant.");
  }
  if (
    document.response_types !== undefined &&
    !document.response_types.includes("code")
  ) {
    return refuse("The client doesn't use the code response type.");
  }

  return {
    ok: true,
    metadata: {
      clientId,
      name: document.client_name ?? null,
      redirectUris: document.redirect_uris,
    },
  };
}
