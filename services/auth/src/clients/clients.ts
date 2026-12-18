import { eq } from "drizzle-orm";
import {
  oauthClients,
  type OAuthClient,
  type DatabaseClient,
} from "@live-show-tracker/db";
import type { AuthDeps } from "../deps.ts";
import { before, Lifetime } from "../lifetimes.ts";
import type { OAuthErrorCode } from "../oauth/responses.ts";
import { matchesHash } from "../oauth/secrets.ts";
import {
  isMetadataDocumentClientId,
  loadMetadataDocument,
} from "./metadata-document.ts";

export type ClientLookup =
  | { ok: true; client: OAuthClient }
  | { ok: false; reason: string; transient: boolean };

/** A client as stored, by its public `client_id`. Never fetches anything. */
export async function findOAuthClientByClientId(
  db: DatabaseClient,
  clientId: string,
): Promise<OAuthClient | undefined> {
  const [client] = await db
    .select()
    .from(oauthClients)
    .where(eq(oauthClients.clientId, clientId));
  return client;
}

/**
 * The client an authorization request names. A metadata document client is created
 * on its first valid fetch, and refetched when the stored copy is over an hour old; a
 * failed fetch is never stored. A DCR client must already be registered.
 *
 * A fixed hour is simpler than honouring the document's HTTP cache headers, which the
 * draft only recommends. Only `/authorize` refetches; the token endpoint always uses
 * the stored copy, so a slow client host never stalls a token request.
 */
export async function clientForAuthorization(
  deps: AuthDeps,
  clientId: string,
): Promise<ClientLookup> {
  const existing = await findOAuthClientByClientId(deps.db, clientId);
  if (!isMetadataDocumentClientId(clientId)) {
    return existing?.kind === "dynamic"
      ? { ok: true, client: existing }
      : { ok: false, reason: "Unknown client.", transient: false };
  }

  const now = deps.now();
  const fresh =
    existing?.metadataFetchedAt != null &&
    existing.metadataFetchedAt > before(now, Lifetime.metadataDocument);
  if (existing !== undefined && fresh) return { ok: true, client: existing };

  const result = await loadMetadataDocument(
    clientId,
    deps.config.issuer,
    deps.fetchMetadataDocument,
  );
  if (!result.ok) return result;

  const values = {
    name: result.metadata.name,
    redirectUris: result.metadata.redirectUris,
    metadataFetchedAt: now,
  };
  const [client] = await deps.db
    .insert(oauthClients)
    .values({
      clientId,
      kind: "metadata_document",
      tokenEndpointAuthMethod: "none",
      ...values,
    })
    .onConflictDoUpdate({ target: oauthClients.clientId, set: values })
    .returning();
  return { ok: true, client: client! };
}

export type ClientAuthentication =
  | { ok: true; client: OAuthClient }
  | {
      ok: false;
      error: OAuthErrorCode;
      description: string;
      basicChallenge: boolean;
    };

/**
 * Authenticate the client calling the token or revocation endpoint, by the method it
 * registered and no other:
 * - `client_secret_basic`: HTTP Basic credentials (each part form-urlencoded, as
 *   RFC 6749 §2.3.1 says);
 * - `client_secret_post`: `client_id` and `client_secret` in the body;
 * - `none` (public clients): `client_id` in the body and no secret anywhere.
 */
export async function authenticateClient(
  db: DatabaseClient,
  authorization: string | undefined,
  body: Record<string, string>,
): Promise<ClientAuthentication> {
  const refuse = (description: string, basicChallenge = false) =>
    ({
      ok: false,
      error: "invalid_client",
      description,
      basicChallenge,
    }) as const;

  const basic = parseBasic(authorization);
  if (authorization !== undefined && basic === undefined) {
    return refuse("The Authorization header isn't valid Basic auth.", true);
  }
  if (basic !== undefined && body.client_secret !== undefined) {
    return refuse("Use one client authentication method, not two.");
  }

  const clientId = basic?.clientId ?? body.client_id;
  if (clientId === undefined || clientId === "") {
    return refuse("The client isn't identified.");
  }
  if (
    basic !== undefined &&
    body.client_id !== undefined &&
    body.client_id !== basic.clientId
  ) {
    return refuse("The client_id doesn't match the credentials.", true);
  }

  const client = await findOAuthClientByClientId(db, clientId);
  if (client === undefined)
    return refuse("Unknown client.", basic !== undefined);

  const method = client.tokenEndpointAuthMethod;
  const secret = basic?.secret ?? body.client_secret;
  const usedMethod =
    basic !== undefined
      ? "client_secret_basic"
      : body.client_secret !== undefined
        ? "client_secret_post"
        : "none";
  if (usedMethod !== method) {
    return refuse(
      `This client authenticates with ${method}.`,
      basic !== undefined,
    );
  }
  if (method !== "none") {
    if (
      secret === undefined ||
      client.secretHash === null ||
      !matchesHash(secret, client.secretHash)
    ) {
      return refuse("The client credentials are wrong.", basic !== undefined);
    }
  }
  return { ok: true, client };
}

/** Parse an HTTP Basic `Authorization` header into its two parts. */
export function parseBasic(
  header: string | undefined,
): { clientId: string; secret: string } | undefined {
  const match = header?.match(/^Basic\s+([A-Za-z0-9+/=]+)\s*$/i);
  if (!match) return undefined;
  const decoded = Buffer.from(match[1]!, "base64").toString("utf8");
  const colon = decoded.indexOf(":");
  if (colon < 0) return undefined;
  try {
    return {
      clientId: decodeURIComponent(decoded.slice(0, colon).replace(/\+/g, " ")),
      secret: decodeURIComponent(decoded.slice(colon + 1).replace(/\+/g, " ")),
    };
  } catch {
    return undefined;
  }
}
