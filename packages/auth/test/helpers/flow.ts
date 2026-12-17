import type { AuthApp } from "../../src/app.ts";
import { createHash, randomBytes } from "node:crypto";
import { expect } from "vitest";
import { RESOURCE } from "./deps.ts";

/**
 * Drives the authorization flow through `app.request()`, the way a chat host and a
 * user's browser would, keeping the browser's cookies between requests.
 */
export class Browser {
  readonly cookies = new Map<string, string>();
  readonly app: AuthApp;

  constructor(app: AuthApp) {
    this.app = app;
  }

  async get(url: string): Promise<Response> {
    return this.remember(
      await this.app.request(pathOf(url), { headers: this.cookieHeader() }),
    );
  }

  async post(url: string, form: Record<string, string>): Promise<Response> {
    return this.remember(
      await this.app.request(pathOf(url), {
        method: "POST",
        headers: {
          ...this.cookieHeader(),
          "Content-Type": "application/x-www-form-urlencoded",
        },
        body: new URLSearchParams(form).toString(),
      }),
    );
  }

  private cookieHeader(): Record<string, string> {
    if (this.cookies.size === 0) return {};
    const pairs = [...this.cookies].map(([name, value]) => `${name}=${value}`);
    return { Cookie: pairs.join("; ") };
  }

  private remember(response: Response): Response {
    for (const header of response.headers.getSetCookie()) {
      const [pair, ...attributes] = header.split(";");
      const [name, value] = pair!.split("=") as [string, string];
      const expired = attributes.some((attribute) =>
        /^\s*max-age=0\s*$/i.test(attribute),
      );
      if (expired || value === "") this.cookies.delete(name);
      else this.cookies.set(name, value);
    }
    return response;
  }
}

function pathOf(url: string): string {
  const parsed = new URL(url, "https://auth.test");
  return parsed.pathname + parsed.search;
}

export function pkcePair(): { verifier: string; challenge: string } {
  const verifier = randomBytes(32).toString("base64url");
  const challenge = createHash("sha256").update(verifier).digest("base64url");
  return { verifier, challenge };
}

/** The redirect target of a 302/303 response. */
export function location(response: Response): URL {
  expect([302, 303]).toContain(response.status);
  return new URL(response.headers.get("location")!);
}

export const HOST_CALLBACK = "https://host.example/callback";

export type RegisteredClient = {
  clientId: string;
  secret?: string;
  redirectUri: string;
  method?: "none" | "client_secret_basic" | "client_secret_post";
};

/** Register a client by DCR. */
export async function registerClient(
  app: AuthApp,
  method: "none" | "client_secret_basic" | "client_secret_post" = "none",
  redirectUri = HOST_CALLBACK,
): Promise<RegisteredClient> {
  const response = await app.request("/register", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      client_name: "Test Host",
      redirect_uris: [redirectUri],
      token_endpoint_auth_method: method,
    }),
  });
  expect(response.status).toBe(201);
  const body = (await response.json()) as {
    client_id: string;
    client_secret?: string;
  };
  return {
    clientId: body.client_id,
    ...(body.client_secret === undefined ? {} : { secret: body.client_secret }),
    redirectUri,
    method,
  };
}

export type AuthorizeParams = {
  client: RegisteredClient;
  scope?: string;
  resource?: string | null;
  state?: string;
  challenge?: string;
};

/** `GET /authorize` with sensible defaults; `null` leaves a parameter out. */
export function authorizeUrl(
  params: AuthorizeParams,
  overrides: Record<string, string | null> = {},
): string {
  const query: Record<string, string | null> = {
    response_type: "code",
    client_id: params.client.clientId,
    redirect_uri: params.client.redirectUri,
    state: params.state ?? "host-state",
    code_challenge: params.challenge ?? pkcePair().challenge,
    code_challenge_method: "S256",
    scope: params.scope ?? null,
    resource: params.resource === undefined ? RESOURCE : params.resource,
    ...overrides,
  };
  const search = new URLSearchParams();
  for (const [name, value] of Object.entries(query)) {
    if (value !== null) search.set(name, value);
  }
  return `/authorize?${search}`;
}

/** Follow `/authorize` to Google and back; returns the callback's response. */
export async function signIn(
  browser: Browser,
  url: string,
  googleParams: Record<string, string> = { code: "google-code" },
): Promise<Response> {
  const toGoogle = location(await browser.get(url));
  const state = toGoogle.searchParams.get("state")!;
  const callback = new URLSearchParams({ ...googleParams, state });
  return browser.get(`/callback/google?${callback}`);
}

/** The hidden handle on a rendered consent page. */
export async function consentHandle(page: Response): Promise<string> {
  expect(page.status).toBe(200);
  const html = await page.text();
  expect(html).toContain('action="/consent"');
  return html.match(/name="handle" value="([^"]+)"/)![1]!;
}

/** Answer the consent page. */
export async function answerConsent(
  browser: Browser,
  page: Response,
  answer: { decision: "approve" | "deny"; write?: boolean },
): Promise<Response> {
  const handle = await consentHandle(page);
  return browser.post("/consent", {
    handle,
    decision: answer.decision,
    ...(answer.write === false ? {} : { write: "on" }),
  });
}

/**
 * Run the whole browser side: authorize, sign in, approve if asked (granting write
 * unless `write: false`). Returns the redirect back to the client.
 */
export async function authorizeToRedirect(
  browser: Browser,
  params: AuthorizeParams,
  options: { write?: boolean } = {},
): Promise<URL> {
  let response = await signIn(browser, authorizeUrl(params));
  if (response.status === 200) {
    response = await answerConsent(browser, response, {
      decision: "approve",
      ...options,
    });
  }
  return location(response);
}

/** The full browser side, ending with the code the client receives. */
export async function authorizeToCode(
  browser: Browser,
  params: AuthorizeParams,
  options: { write?: boolean } = {},
): Promise<string> {
  const redirect = await authorizeToRedirect(browser, params, options);
  const code = redirect.searchParams.get("code");
  expect(code, redirect.search).not.toBeNull();
  return code!;
}

/**
 * `POST /token` as the client: authenticates by the client's own method (Basic for
 * `client_secret_basic` clients, body fields otherwise) unless `auth` overrides it.
 */
export async function tokenRequest(
  app: AuthApp,
  client: RegisteredClient,
  params: Record<string, string>,
  auth: "basic" | "post" | "none" = client.secret === undefined
    ? "none"
    : (client.method ?? "client_secret_basic") === "client_secret_post"
      ? "post"
      : "basic",
): Promise<Response> {
  const body = new URLSearchParams(params);
  const headers: Record<string, string> = {
    "Content-Type": "application/x-www-form-urlencoded",
  };
  if (auth === "basic") {
    const pair = `${encodeURIComponent(client.clientId)}:${encodeURIComponent(client.secret ?? "")}`;
    headers.Authorization = `Basic ${Buffer.from(pair).toString("base64")}`;
  } else {
    body.set("client_id", client.clientId);
    if (auth === "post") body.set("client_secret", client.secret ?? "");
  }
  return app.request("/token", {
    method: "POST",
    headers,
    body: body.toString(),
  });
}

/** Exchange a code for tokens; returns the parsed response and its status. */
export async function exchange(
  app: AuthApp,
  client: RegisteredClient,
  code: string,
  verifier: string,
  extra: Record<string, string> = {},
): Promise<{ status: number; body: Record<string, string | number> }> {
  const response = await tokenRequest(app, client, {
    grant_type: "authorization_code",
    code,
    code_verifier: verifier,
    redirect_uri: client.redirectUri,
    ...extra,
  });
  return {
    status: response.status,
    body: (await response.json()) as Record<string, string | number>,
  };
}

/** Run the whole flow for a client and return its first tokens. */
export async function connect(
  app: AuthApp,
  client: RegisteredClient,
  options: { write?: boolean; scope?: string } = {},
): Promise<{ accessToken: string; refreshToken: string; scope: string }> {
  const { verifier, challenge } = pkcePair();
  const code = await authorizeToCode(
    new Browser(app),
    { client, challenge, ...(options.scope ? { scope: options.scope } : {}) },
    options,
  );
  const { status, body } = await exchange(app, client, code, verifier);
  expect(status, JSON.stringify(body)).toBe(200);
  return {
    accessToken: body.access_token as string,
    refreshToken: body.refresh_token as string,
    scope: body.scope as string,
  };
}

/** `POST /introspect` as our API would, with the configured credentials by default. */
export async function introspect(
  app: AuthApp,
  token: string,
  credentials: { clientId: string; secret: string } | null = {
    clientId: "api",
    secret: "api-introspection-secret",
  },
): Promise<{ status: number; body: Record<string, unknown> }> {
  const headers: Record<string, string> = {
    "Content-Type": "application/x-www-form-urlencoded",
  };
  if (credentials !== null) {
    const pair = `${credentials.clientId}:${credentials.secret}`;
    headers.Authorization = `Basic ${Buffer.from(pair).toString("base64")}`;
  }
  const response = await app.request("/introspect", {
    method: "POST",
    headers,
    body: new URLSearchParams({ token }).toString(),
  });
  return {
    status: response.status,
    body: (await response.json()) as Record<string, unknown>,
  };
}

/** `POST /revoke` as the client. */
export async function revoke(
  app: AuthApp,
  client: RegisteredClient,
  token: string,
): Promise<Response> {
  const body = new URLSearchParams({ token, client_id: client.clientId });
  return app.request("/revoke", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: body.toString(),
  });
}
