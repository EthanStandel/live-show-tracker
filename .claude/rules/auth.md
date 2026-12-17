---
paths:
  - "packages/auth/**"
---

# Auth service (`packages/auth`)

An OAuth 2.1 authorization server for chat hosts (spec 002): client registration by
Client ID Metadata Document or DCR, Google sign-in, consent, opaque access and refresh
tokens, revocation and introspection. What it must do is in
[specs/002-auth-flow/SPEC.md](../../specs/002-auth-flow/SPEC.md); how, and why, in its
PLAN.md decisions. Hand-written on Hono; no OAuth server framework.

## Shape

- `src/index.ts` is the package's public face: `introspectAccessToken`,
  `loadIntrospectionConfig` and the scope types only. Nothing it imports may pull in
  Hono, the database or the server, since the API/MCP server imports it. It becomes
  a library package of its own under BACKLOG-001 (README).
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
- Its tables are the `oauth_*` tables in `packages/db` (schema rules in `db.md`). Only
  this package writes them.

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
with a cookie-keeping `Browser`. Test the decisions in PLAN.md, not Hono or Postgres.

## Running it

`npm run auth:dev` needs every auth variable in the root `.env` (copy
`.env.example` and fill in the Google client and the introspection secret); none has a
fallback in code. With the default PGlite database the service holds
`packages/db/pgdata/` open: stop it before `db:migrate` or `db:studio`.
`npm run try-flow -w @live-show-tracker/auth` runs a real sign-in end to end.
