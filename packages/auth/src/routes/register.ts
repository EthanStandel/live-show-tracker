import { registerClient } from "../clients/dynamic-registration.ts";
import type { AuthHandler } from "../deps.ts";
import { jsonError, NO_STORE } from "../oauth/responses.ts";

/** `POST /register`: Dynamic Client Registration (RFC 7591). */
export const register: AuthHandler = async (c) => {
  const deps = c.get("deps");
  let body: unknown;
  try {
    body = await c.req.json();
  } catch {
    return jsonError(
      c,
      "invalid_client_metadata",
      "The request body must be JSON.",
    );
  }
  const result = await registerClient(deps, body);
  if (!result.ok) return jsonError(c, result.error, result.description);
  return c.json(result.response, 201, NO_STORE);
};
