import type { Context } from "hono";
import { html } from "hono/html";
import { page } from "./layout.ts";

/**
 * An error shown here instead of being sent back to the client: used whenever the
 * client or its redirect URI can't be trusted, so redirecting would be unsafe.
 */
export function errorPage(
  c: Context,
  message: string,
  status: 400 | 503 = 400,
): Response | Promise<Response> {
  return page(
    c,
    "Can't continue",
    html`<h1>Can't continue</h1>
      <p>${message}</p>
      <p class="note">
        Go back to the app you came from and try connecting again.
      </p>`,
    status,
  );
}
