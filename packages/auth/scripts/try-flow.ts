// Usage: npm run try-flow -w @live-show-tracker/auth (with the auth service running;
// the npm script loads the root .env with --env-file-if-exists)
//
// Plays a chat host against the running auth service, end to end with real Google
// sign-in: registers by DCR with a loopback redirect, prints the authorize URL for
// you to open, catches the redirect, exchanges the code (PKCE), and checks the access
// token with `introspectAccessToken`, as the API/MCP server will.
import { createHash, randomBytes } from "node:crypto";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { loadAuthConfig } from "../src/config.ts";
import { introspectAccessToken } from "../src/introspect-access-token.ts";
import { loadIntrospectionConfig } from "../src/introspection-config.ts";

const { issuer, resources } = loadAuthConfig();
const resource = resources[0];
// What the API/MCP server will load at its startup.
const introspection = loadIntrospectionConfig();

const callback = createServer();
await new Promise<void>((resolve) => callback.listen(0, "127.0.0.1", resolve));
const redirectUri = `http://127.0.0.1:${(callback.address() as AddressInfo).port}/callback`;

const registered = await post(
  "/register",
  JSON.stringify({
    client_name: "try-flow script",
    redirect_uris: [redirectUri],
    token_endpoint_auth_method: "none",
  }),
  "application/json",
);
const clientId = registered.client_id as string;
console.log(`Registered client ${clientId}`);

const verifier = randomBytes(32).toString("base64url");
const state = randomBytes(16).toString("base64url");
const authorize = new URL("/authorize", issuer);
authorize.search = new URLSearchParams({
  response_type: "code",
  client_id: clientId,
  redirect_uri: redirectUri,
  state,
  code_challenge: createHash("sha256").update(verifier).digest("base64url"),
  code_challenge_method: "S256",
  resource,
}).toString();
console.log(
  `\nOpen this URL in a browser and sign in with Google:\n\n${authorize}\n`,
);

const params = await nextRedirect(callback);
if (params.get("state") !== state) fail("state doesn't match");
if (params.get("iss") !== issuer)
  fail(`iss is ${params.get("iss")}, expected ${issuer}`);
const code = params.get("code");
if (code === null)
  fail(
    `authorization failed: ${params.get("error")} (${params.get("error_description")})`,
  );

const tokens = await post(
  "/token",
  new URLSearchParams({
    grant_type: "authorization_code",
    client_id: clientId,
    code,
    code_verifier: verifier,
    redirect_uri: redirectUri,
    resource,
  }).toString(),
  "application/x-www-form-urlencoded",
);
console.log(
  `Token response: scope "${tokens.scope}", expires in ${tokens.expires_in}s, refresh token ${tokens.refresh_token ? "issued" : "missing"}`,
);

const check = await introspectAccessToken(
  tokens.access_token as string,
  resource,
  introspection,
);
if (!check.active)
  fail(`introspectAccessToken says inactive (${check.reason})`);
console.log(
  `\nintrospectAccessToken: user ${check.userId}, scopes ${check.scopes.join(" ")}, client ${check.clientId}, expires ${check.expiresAt.toISOString()}`,
);
console.log("\nThe full flow works.");

async function post(
  path: string,
  body: string,
  type: string,
): Promise<Record<string, unknown>> {
  const response = await fetch(new URL(path, issuer), {
    method: "POST",
    headers: { "Content-Type": type },
    body,
  });
  const json = (await response.json()) as Record<string, unknown>;
  if (!response.ok)
    fail(`${path} answered ${response.status}: ${JSON.stringify(json)}`);
  return json;
}

function nextRedirect(server: Server): Promise<URLSearchParams> {
  return new Promise((resolve) => {
    server.on("request", (request, response) => {
      const url = new URL(request.url ?? "/", redirectUri);
      if (url.pathname !== "/callback") {
        response.writeHead(404).end();
        return;
      }
      response.writeHead(200, { "Content-Type": "text/plain" });
      response.end("Done. Return to the terminal.");
      server.close();
      resolve(url.searchParams);
    });
  });
}

function fail(message: string): never {
  console.error(`\nFailed: ${message}`);
  process.exit(1);
}
