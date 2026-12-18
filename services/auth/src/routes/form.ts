import type { Context } from "hono";

/**
 * The string fields of a form-urlencoded body (the token, revocation and introspection
 * endpoints all take one, RFC 6749 §3.2). Anything else (JSON, files) gives an empty
 * record, so the endpoint reports the missing parameters.
 */
export async function formFields(c: Context): Promise<Record<string, string>> {
  const type = c.req.header("content-type") ?? "";
  if (!type.toLowerCase().startsWith("application/x-www-form-urlencoded")) {
    return {};
  }
  const body = await c.req.parseBody();
  const fields: Record<string, string> = {};
  for (const [name, value] of Object.entries(body)) {
    if (typeof value === "string") fields[name] = value;
  }
  return fields;
}
