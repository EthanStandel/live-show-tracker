import type { Context } from "hono";
import { html } from "hono/html";
import type { HtmlEscapedString } from "hono/utils/html";

type Html = HtmlEscapedString | Promise<HtmlEscapedString>;

/**
 * Headers for every page this server renders. The consent page is the one an attacker
 * would most like to frame (clickjacking), so framing is refused; scripts aren't used
 * at all, and forms may only post back here, plus the one destination a page names
 * (see `formActionSource`).
 */
function pageHeaders(formRedirectsTo: string | undefined) {
  const formAction = ["'self'"];
  const extra =
    formRedirectsTo === undefined
      ? undefined
      : formActionSource(formRedirectsTo);
  if (extra !== undefined) formAction.push(extra);
  return {
    "Content-Security-Policy": `default-src 'none'; style-src 'unsafe-inline'; form-action ${formAction.join(" ")}; frame-ancestors 'none'; base-uri 'none'`,
    "X-Frame-Options": "DENY",
    "X-Content-Type-Options": "nosniff",
    "Referrer-Policy": "no-referrer",
    "Cache-Control": "no-store",
  };
}

const CSP_SAFE_ORIGIN = /^https?:\/\/[a-z0-9.-]+(:\d+)?$/;

/**
 * The `form-action` source that lets a form's response redirect to `url`. Browsers
 * apply `form-action` to the redirects after a form post too, so the consent page,
 * whose answer is a 303 to the client's redirect URI, must allow that URI's origin, or
 * the browser blocks it. That origin is where the server sends the browser anyway, so
 * allowing it widens nothing. CSP can't name an IPv6 host, so the loopback `[::1]`
 * (the only one a redirect URI may use) gets the `http:` scheme instead. A host CSP
 * would misread (`;`, `'`, `,` and others survive URL parsing) gets nothing, so a
 * redirect URI can never add to the policy.
 */
export function formActionSource(url: string): string | undefined {
  const { protocol, hostname, origin } = new URL(url);
  if (protocol === "http:" && hostname === "[::1]") return "http:";
  return CSP_SAFE_ORIGIN.test(origin) ? origin : undefined;
}

/**
 * Render a page. `hono/html` escapes every interpolated value. `formRedirectsTo` is a
 * URL the page's form answers may redirect to, outside this server.
 */
export function page(
  c: Context,
  title: string,
  body: Html,
  status: 200 | 400 | 503 = 200,
  options: { formRedirectsTo?: string } = {},
): Response | Promise<Response> {
  return c.html(
    html`<!doctype html>
      <html lang="en">
        <head>
          <meta charset="utf-8" />
          <meta name="viewport" content="width=device-width, initial-scale=1" />
          <title>${title} · Live Show Tracker</title>
          <style>
            body {
              font:
                16px/1.5 system-ui,
                sans-serif;
              max-width: 32rem;
              margin: 3rem auto;
              padding: 0 1rem;
              color: #1f2328;
            }
            .host {
              font-weight: 600;
            }
            .note {
              color: #59636e;
              font-size: 0.9rem;
            }
            ul {
              padding-left: 1.2rem;
            }
            button {
              font: inherit;
              padding: 0.5rem 1rem;
              margin-right: 0.5rem;
            }
          </style>
        </head>
        <body>
          ${body}
        </body>
      </html>`,
    status,
    pageHeaders(options.formRedirectsTo),
  );
}
