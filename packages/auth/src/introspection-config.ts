import { z } from "zod";
import { isLocalHost } from "./local-host.ts";

/**
 * What a caller of the introspection endpoint needs: where the auth service is and the
 * credentials it accepts. The API/MCP server loads only this (it has no Google
 * secrets); the auth service's own `loadAuthConfig` checks the same variables.
 */
export type IntrospectionConfig = {
  /** The auth service's public URL, with no path or trailing slash. */
  issuer: string;
  clientId: string;
  secret: string;
};

/** A variable that must be set to something other than whitespace. */
export function requiredEnv(name: string) {
  return z
    .string({ error: `${name} is required` })
    .trim()
    .min(1, `${name} is required`);
}

const issuerUrl = requiredEnv("AUTH_ISSUER_URL").transform((value, ctx) => {
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    ctx.addIssue({ code: "custom", message: "AUTH_ISSUER_URL is not a URL" });
    return z.NEVER;
  }
  if (
    url.protocol !== "https:" &&
    !(url.protocol === "http:" && isLocalHost(url))
  ) {
    ctx.addIssue({
      code: "custom",
      message:
        "AUTH_ISSUER_URL must use https (http is allowed only for localhost)",
    });
    return z.NEVER;
  }
  if (url.pathname !== "/" || url.search !== "" || url.hash !== "") {
    ctx.addIssue({
      code: "custom",
      message: "AUTH_ISSUER_URL must have no path, query or fragment",
    });
    return z.NEVER;
  }
  return url.origin;
});

/** The variables both the auth service and its introspection callers read. */
export const introspectionEnvShape = {
  AUTH_ISSUER_URL: issuerUrl,
  AUTH_INTROSPECTION_CLIENT_ID: requiredEnv("AUTH_INTROSPECTION_CLIENT_ID"),
  AUTH_INTROSPECTION_SECRET: requiredEnv("AUTH_INTROSPECTION_SECRET"),
};

/**
 * Parse environment variables with `schema`. Empty strings count as unset, as in
 * `.env.example`. Throws one error listing every missing or invalid variable, so a
 * service fails at startup rather than at first use.
 */
export function parseEnv<Schema extends z.ZodType>(
  schema: Schema,
  env: Record<string, string | undefined>,
  what: string,
): z.output<Schema> {
  const present = Object.fromEntries(
    Object.entries(env).filter(
      ([, value]) => value !== undefined && value !== "",
    ),
  );
  const parsed = schema.safeParse(present);
  if (!parsed.success) {
    const problems = parsed.error.issues.map((issue) => `- ${issue.message}`);
    throw new Error(`Invalid ${what} configuration:\n${problems.join("\n")}`);
  }
  return parsed.data;
}

/**
 * Read `AUTH_ISSUER_URL`, `AUTH_INTROSPECTION_CLIENT_ID` and
 * `AUTH_INTROSPECTION_SECRET` (from `process.env` by default, which the caller's entry
 * point fills from the root `.env`). Every one is required.
 */
export function loadIntrospectionConfig(
  env: Record<string, string | undefined> = process.env,
): IntrospectionConfig {
  const values = parseEnv(
    z.object(introspectionEnvShape),
    env,
    "introspection",
  );
  return {
    issuer: values.AUTH_ISSUER_URL,
    clientId: values.AUTH_INTROSPECTION_CLIENT_ID,
    secret: values.AUTH_INTROSPECTION_SECRET,
  };
}
