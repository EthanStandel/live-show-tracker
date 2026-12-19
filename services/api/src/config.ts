import {
  introspectionEnvShape,
  isLocalHost,
  parseEnv,
  requiredEnv,
  type IntrospectionConfig,
} from "@live-show-tracker/auth";
import { z } from "zod";

/** Everything the API service is configured with. Built once, at startup. */
export type ApiConfig = {
  /** Public URL of this service, with no path or trailing slash: `https://api.example`. */
  url: string;
  /** Port to listen on: the URL's port, or the scheme's default (80 for http, 443 for https). */
  port: number;
  /** The auth service: where hosts sign users in, and where this service checks tokens. */
  authService: IntrospectionConfig;
};

// The same rules as the auth service's AUTH_ISSUER_URL (packages/auth): this URL will
// name the MCP endpoint's resource (`<API_URL>/mcp`, as AUTH_RESOURCES lists it), and
// chat hosts only send tokens to an HTTPS resource, so plain http is for localhost only.
const apiUrl = requiredEnv("API_URL").transform((value, ctx) => {
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    ctx.addIssue({ code: "custom", message: "API_URL is not a URL" });
    return z.NEVER;
  }
  if (
    url.protocol !== "https:" &&
    !(url.protocol === "http:" && isLocalHost(url))
  ) {
    ctx.addIssue({
      code: "custom",
      message: "API_URL must use https",
    });
    return z.NEVER;
  }
  if (url.pathname !== "/" || url.search !== "" || url.hash !== "") {
    ctx.addIssue({
      code: "custom",
      message: "API_URL must have no path, query or fragment",
    });
    return z.NEVER;
  }
  return url.origin;
});

const envSchema = z.object({ API_URL: apiUrl, ...introspectionEnvShape });

/**
 * The port an origin's URL names, or its scheme's default when it names none. As in
 * the auth service, there is deliberately no separate port variable; a deployment
 * behind a TLS-terminating proxy, where the public and listening ports differ, will
 * need one. (Services can't import each other, and this is too small for a package.)
 */
function portOf(origin: string): number {
  const url = new URL(origin);
  if (url.port !== "") return Number(url.port);
  return url.protocol === "https:" ? 443 : 80;
}

/**
 * Read the API service's configuration from environment variables (`process.env` by
 * default, which the entry point fills from the root `.env`). Every variable is
 * required; one error lists every missing or invalid one, so the service fails at
 * startup rather than at first use. Empty strings count as unset.
 */
export function loadApiConfig(
  env: Record<string, string | undefined> = process.env,
): ApiConfig {
  const values = parseEnv(envSchema, env, "API");
  return {
    url: values.API_URL,
    port: portOf(values.API_URL),
    authService: {
      issuer: values.AUTH_ISSUER_URL,
      clientId: values.AUTH_INTROSPECTION_CLIENT_ID,
      secret: values.AUTH_INTROSPECTION_SECRET,
    },
  };
}
