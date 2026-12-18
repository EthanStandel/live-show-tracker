import type { OAuthClient } from "@live-show-tracker/db";
import type { Context } from "hono";
import { html } from "hono/html";
import type { Scope } from "@live-show-tracker/auth";
import { isMetadataDocumentClientId } from "../clients/metadata-document.ts";
import { page } from "./layout.ts";

const DESCRIPTIONS: Record<Scope, string> = {
  "shows:read": "See the shows you've been to and plan to see",
  "shows:write": "Add, change and remove shows in your record",
};

/**
 * Who the client is, as the user should judge it: the host it really lives on (the
 * metadata document's host, or the redirect URI's for a DCR client). Any client can
 * call itself "Claude", so its own name is only shown as a claim.
 */
export function clientHost(client: OAuthClient, redirectUri: string): string {
  return new URL(
    isMetadataDocumentClientId(client.clientId) ? client.clientId : redirectUri,
  ).host;
}

export function consentPage(
  c: Context,
  options: {
    client: OAuthClient;
    redirectUri: string;
    handle: string;
    scopes: Scope[];
    email: string;
  },
): Response | Promise<Response> {
  const host = clientHost(options.client, options.redirectUri);
  const readRequested = options.scopes.includes("shows:read");
  const writeRequested = options.scopes.includes("shows:write");
  return page(
    c,
    "Allow access?",
    html`<h1>Allow access?</h1>
      <p>
        <span class="host">${host}</span> wants to use your Live Show Tracker
        account (${options.email}).
      </p>
      ${
        options.client.name
          ? html`<p class="note">It calls itself “${options.client.name}”.</p>`
          : ""
      }
      <form method="post" action="/consent">
        <input type="hidden" name="handle" value="${options.handle}" />
        <p>It will be able to:</p>
        <ul>
          ${readRequested ? html`<li>${DESCRIPTIONS["shows:read"]}</li>` : ""}
          ${
            writeRequested
              ? html`<li>
                  <label>
                    <input type="checkbox" name="write" value="on" checked />
                    ${DESCRIPTIONS["shows:write"]}
                  </label>
                </li>`
              : ""
          }
        </ul>
        <button type="submit" name="decision" value="approve">Allow</button>
        <button type="submit" name="decision" value="deny">Deny</button>
      </form>`,
    200,
    // Allow or Deny, the answer is a 303 to the client.
    { formRedirectsTo: options.redirectUri },
  );
}
