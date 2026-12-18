# Auth service (`services/auth`)

`@live-show-tracker/auth-service`: an OAuth 2.1 authorization server for chat hosts
(Claude, ChatGPT, Gemini), as the MCP authorization spec describes it. A host registers
(by Client ID Metadata Document or Dynamic Client Registration), the user signs in with
Google and approves the host on a consent page, and the host gets opaque access and
refresh tokens bound to one resource. Resource servers check those tokens through
`/introspect`, using `@live-show-tracker/auth` (`packages/auth`).

Hand-written on Hono; no OAuth server framework (`src/app.ts` says why). The code
comments carry the reasoning behind each rule.

## Endpoints

| Route                                         | What                                                              |
| --------------------------------------------- | ----------------------------------------------------------------- |
| `GET /.well-known/oauth-authorization-server` | Server metadata (RFC 8414); no OpenID Connect discovery           |
| `POST /register`                              | Dynamic Client Registration (RFC 7591)                            |
| `GET /authorize`                              | Start an authorization: check the client, send the user to Google |
| `GET /callback/google`                        | Back from Google: find or create the user, show consent           |
| `POST /consent`                               | The user's answer; issues the code                                |
| `POST /token`                                 | Authorization code (PKCE S256 only) and refresh token grants      |
| `POST /revoke`                                | Token revocation (RFC 7009)                                       |
| `POST /introspect`                            | Token introspection (RFC 7662), for our own services only         |

## Shape

- `src/server.ts` is the entry point (its npm scripts load the root `.env` with
  `--env-file-if-exists`; it calls `loadAuthConfig()`, serves, and runs
  `cleanStaleAuthDataFromDatabase()` at start and hourly). `createAuthApp(deps)` in
  `src/app.ts` builds the app from `AuthDeps` (`src/deps.ts`): database, config,
  `SignInProvider` (`src/sign-in-provider.ts`; Google's is `src/google.ts`), clock,
  metadata fetcher. Tests substitute every one; keep new outside dependencies in
  `AuthDeps`.
- `app.ts` is the route table (`app.get("/authorize", authorize)`). A middleware puts
  `deps` on every request; handlers are `AuthHandler`s that read `c.get("deps")`,
  never a module-level singleton, so each test file builds its own app.
- One file per endpoint in `src/routes/`; storage logic in `src/grants/` and
  `src/clients/`; protocol helpers in `src/oauth/`; HTML in `src/pages/`.
- Anything a resource server also needs (scopes, resource URLs, env parsing, the
  introspection response type) lives in `@live-show-tracker/auth` and is imported from
  there, never duplicated here.
- Its tables are the `oauth_*` tables in `packages/db` (see that README). Only this
  service writes them.

## Rules that keep it safe

- **Secrets:** every token, code, client secret and request handle comes from
  `newSecret(kind)` (prefixed, 256 random bits) and is stored only as `hashSecret()`.
  Compare caller-supplied secrets with `secretsEqual`/`matchesHash` (constant time).
  Never log a request body, header or query string; `requestLog` logs method, path,
  status and duration only.
- **Time:** use `deps.now()`, never `new Date()`, in anything that checks or sets an
  expiry (the server passes the real clock). Lifetimes live in `src/lifetimes.ts`.
- **Redirects to a client:** always through `clientRedirectUrl()`, which adds `iss`
  (RFC 9207) and `state`. A problem with the client or its redirect URI is shown with
  `errorPage()` and never redirected.
- **Client-supplied URLs:** fetch only through `fetchPublicDocument()` (HTTPS, public
  addresses checked in the connection's own DNS lookup, no redirects, size and time
  limits).
- **Chains:** revoking a grant (`revokeGrant`) revokes everything issued under it; a
  token is active only if it and its grant are unrevoked and it is unexpired. Reuse of
  a spent code or a rotated refresh token revokes the grant.
- **Pages:** render with `page()` (escaping `hono/html`, CSP with
  `frame-ancestors 'none'`, no scripts). A page whose form answer redirects off this
  server passes that URL as `formRedirectsTo`: browsers block the redirect unless
  `form-action` allows it. Tests through `app.request()` never enforce CSP.

## Tests

Vitest in `test/`, each file on its own `memory://` database (`openTestDatabase`,
`emptyAuthTables` between tests) with `testDeps()`: `TestClock`, `FakeSignInProvider`,
`FakeDocuments`. `test/helpers/flow.ts` drives the whole flow through `app.request()`
with a cookie-keeping `Browser`. Test our own decisions (the rules above, and those
the code comments explain), not Hono or Postgres.

## Running it

1. In the [Google Cloud console](https://console.cloud.google.com/apis/credentials),
   create an OAuth client ID of type **Web application**, with
   `http://localhost:7469/callback/google` (your `AUTH_ISSUER_URL` +
   `/callback/google`) as an authorized redirect URI. The consent screen needs the
   `openid`, `email` and `profile` scopes only.
2. Copy `.env.example` to `.env` at the repo root and fill in `GOOGLE_CLIENT_ID`,
   `GOOGLE_CLIENT_SECRET` and `AUTH_INTROSPECTION_SECRET` (any long random string,
   e.g. `openssl rand -base64 32`). Every auth variable is required; none has a
   fallback in code.
3. `npm run auth-service:dev` starts it on http://localhost:7469 (or `npm run dev`,
   which also rebuilds `packages/db` and `packages/auth` on change). Chat hosts
   discover it at `/.well-known/oauth-authorization-server`.
4. `npm run try-flow -w @live-show-tracker/auth-service` plays a chat host against
   it: open the URL it prints, sign in with Google, approve, and it prints the user the
   token belongs to.

With the default PGlite database the service holds `packages/db/pgdata/` open: stop it
before `npm run db:migrate` or `npm run db:studio`.
