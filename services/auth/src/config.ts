import {
  canonicalResource,
  introspectionEnvShape,
  parseEnv,
  requiredEnv,
} from "@live-show-tracker/auth";
import { z } from "zod";

/** Everything the auth service is configured with. Built once, at startup. */
export type AuthConfig = {
  /** Public URL of this server, with no path or trailing slash: `https://auth.example`. */
  issuer: string;
  /** Port to listen on: the issuer's port, or the scheme's default (80 for http, 443 for https). */
  port: number;
  /** Canonical resource URLs tokens may be issued for; the first is the default. */
  resources: readonly [string, ...string[]];
  google: { clientId: string; clientSecret: string };
  /** The one caller allowed to use the introspection endpoint (our own services). */
  introspection: { clientId: string; secret: string };
};

const resources = requiredEnv("AUTH_RESOURCES").transform((value, ctx) => {
  const list: string[] = [];
  for (const entry of value.split(",").map((item) => item.trim())) {
    if (entry === "") continue;
    const canonical = canonicalResource(entry);
    if (canonical === undefined) {
      ctx.addIssue({
        code: "custom",
        message: `AUTH_RESOURCES: "${entry}" is not an http(s) URL without a fragment`,
      });
      return z.NEVER;
    }
    list.push(canonical);
  }
  const [first, ...rest] = list;
  if (first === undefined) {
    ctx.addIssue({
      code: "custom",
      message: "AUTH_RESOURCES lists no resource",
    });
    return z.NEVER;
  }
  return [first, ...rest] as const;
});

const envSchema = z.object({
  ...introspectionEnvShape,
  AUTH_RESOURCES: resources,
  GOOGLE_CLIENT_ID: requiredEnv("GOOGLE_CLIENT_ID"),
  GOOGLE_CLIENT_SECRET: requiredEnv("GOOGLE_CLIENT_SECRET"),
});

/**
 * The port an origin's URL names, or its scheme's default when it names none. There
 * is deliberately no separate port variable; a deployment behind a TLS-terminating
 * proxy, where the public and listening ports differ, will need one.
 */
function portOf(origin: string): number {
  const url = new URL(origin);
  if (url.port !== "") return Number(url.port);
  return url.protocol === "https:" ? 443 : 80;
}

/**
 * Read the auth service's configuration from environment variables (`process.env` by
 * default, which the entry point fills from the root `.env`). Every variable is
 * required; one error lists every missing or invalid one, so the service fails at
 * startup rather than at first use. Empty strings count as unset.
 */
export function loadAuthConfig(
  env: Record<string, string | undefined> = process.env,
): AuthConfig {
  const values = parseEnv(envSchema, env, "auth");
  return {
    issuer: values.AUTH_ISSUER_URL,
    port: portOf(values.AUTH_ISSUER_URL),
    resources: values.AUTH_RESOURCES,
    google: {
      clientId: values.GOOGLE_CLIENT_ID,
      clientSecret: values.GOOGLE_CLIENT_SECRET,
    },
    introspection: {
      clientId: values.AUTH_INTROSPECTION_CLIENT_ID,
      secret: values.AUTH_INTROSPECTION_SECRET,
    },
  };
}
