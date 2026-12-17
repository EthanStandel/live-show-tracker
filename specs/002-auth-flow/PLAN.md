---
id: "002"
name: auth-flow
---

# 002: Auth flow — plan

Implements [SPEC.md](SPEC.md): a new `packages/auth` workspace that is an OAuth 2.1
authorization server for chat hosts. It handles client registration (CIMD and DCR),
Google sign-in, consent, opaque access and refresh tokens, revocation and
introspection. Its tables are added to `packages/db`, and it exports
`introspectAccessToken` for the future API/MCP server.

## Decisions

Each decision settles _how_ to do something, with its reason. What is wanted is in
SPEC.md.

### Stack

1. **The OAuth server is our own code on [Hono](https://hono.dev), not an OAuth
   server framework.** The established Node frameworks don't fit the spec:
   - `oidc-provider` is an OpenID provider, so it publishes
     `/.well-known/openid-configuration`, which the spec rules out. It also stores
     tokens under their own value rather than a hash, and its storage is a
     key-value adapter, not our Drizzle tables.
   - `@node-oauth/oauth2-server` has no CIMD, no `iss` and no resource indicators.

   The surface is small: seven endpoints and one page. Every rule in the spec needs
   our own tests whichever way we build it. Hono (4.13) works on Web-standard
   `Request`/`Response`, so tests call `app.request()` without opening a port.
   `@hono/node-server` (2.x) serves it in production.

2. **Google sign-in uses `openid-client` (6.x)** for discovery, PKCE, state, nonce and
   ID-token checks against Google. It is the maintained, certified OpenID client;
   hand-written Google handling would be the riskiest part of the code. The flow code
   only sees a provider-neutral `SignInProvider` interface (`src/sign-in-provider.ts`),
   with two methods: build the authorization URL, and finish sign-in to get
   `{ email, emailVerified, name }`. Google's is `createGoogleSignIn` in
   `src/google.ts`. The tests substitute a fake for it, which is the "stubbed Google"
   in the spec (Changes, item 10).
   `prompt=select_account` lets users with several Google accounts choose one on
   purpose.
3. **Request parsing uses `zod` (4.x)** for query strings, form bodies and DCR JSON.
   Each endpoint gets one typed parse, and each failure maps to the right OAuth error.
4. **Fetching client metadata documents uses `undici`'s own `fetch` with an `Agent`
   whose `connect.lookup` filters the resolved addresses.** The address check runs on
   the address actually connected to, which blocks DNS rebinding. Using `undici`'s
   `fetch` with its own `Agent` avoids pairing an Agent with Node's bundled, older
   undici.
   - `ipaddr.js` classifies addresses. Only those whose range is `unicast` (public)
     are allowed, after unwrapping IPv4-mapped IPv6. That is an allowlist, so every
     special-use range in RFC 6890 is refused without listing them.
   - `undici` 8 needs Node ≥ 22.19, so the root `engines` moves from `>=22.18` to
     `>=22.19`. `.nvmrc` is already 24.

### Package shape

5. **`@live-show-tracker/auth` in `packages/auth`, listed after `packages/db` in the
   root workspaces.**
   - The package entry (`src/index.ts`) exports only `introspectAccessToken`,
     `loadIntrospectionConfig` and their types, so the API/MCP server imports no Hono
     and no server code. It becomes a library package of its own under BACKLOG-001
     (README, Backlog).
   - The server starts from `src/server.ts`; its npm scripts load the root `.env`
     with `node --env-file-if-exists=../../.env`. It opens the database with
     `createDatabaseConnection()`, builds the app and listens.
   - The app itself is `createAuthApp(deps)` in `src/app.ts`. It receives the
     database, config, `SignInProvider`, clock and client-metadata fetcher as
     arguments, so tests can replace each of them. `app.ts` is the route table
     (`app.get("/authorize", authorize)`): a middleware puts the deps on each
     request, and every handler reads them with `c.get("deps")`.
   - The package tsconfig adds `erasableSyntaxOnly` and `verbatimModuleSyntax`, so
     `npm run auth:dev` can run `src/server.ts` with Node's type stripping, under
     `--watch`.
6. **Time is injected.** Every expiry check uses `deps.now()`, so tests control the
   clock directly (lifetimes, stale-data cleanup) instead of faking timers.
7. **Configuration is parsed by `zod` at startup** from `process.env`, by
   `loadAuthConfig()`. Every variable is required, with no fallback in code; a
   missing or invalid one fails at startup with a message naming it, not at first
   use. `loadIntrospectionConfig()` checks the three an introspecting service needs,
   with the same rules, and `loadAuthConfig()` reuses them.

<auth-env>

| Variable                       | Local value (`.env.example`) | Meaning                                                                                                      |
| ------------------------------ | ---------------------------- | ------------------------------------------------------------------------------------------------------------ |
| `AUTH_ISSUER_URL`              | `http://localhost:7469`      | Public URL of the auth service; HTTPS required except for localhost; its port (or 80/443) is the listen port |
| `AUTH_RESOURCES`               | `http://localhost:7471/mcp`  | Comma-separated resource URLs tokens may be issued for; first is the default                                 |
| `GOOGLE_CLIENT_ID`             | (yours)                      | Google OAuth client                                                                                          |
| `GOOGLE_CLIENT_SECRET`         | (yours)                      | Google OAuth client secret                                                                                   |
| `AUTH_INTROSPECTION_CLIENT_ID` | `api`                        | The ID our own services introspect with                                                                      |
| `AUTH_INTROSPECTION_SECRET`    | (yours)                      | Their secret                                                                                                 |

All six are required.

</auth-env>

`AUTH_RESOURCES` is configuration the spec doesn't name. The server has to know which
resource URLs it may issue tokens for, and which one to use when a host sends none.
The Gemini app doesn't document sending `resource`.

### Secrets and tokens

8. **Every token, code and DCR client secret is a prefixed random string, stored as a
   SHA-256 hash.**
   - The format is a prefix plus 32 random bytes in base64url. The prefixes are
     `lst_at_` (access token), `lst_rt_` (refresh token), `lst_ac_` (authorization
     code), `lst_cs_` (DCR client secret) and `lst_ar_` (authorization-request
     handle).
   - With 256 random bits there is nothing to guess, so a fast unsalted hash is safe,
     and lookup stays a unique-index hit. bcrypt or argon2 only matter for
     low-entropy secrets.
   - The prefixes let secret scanners recognise leaked tokens. They also let
     revocation and introspection tell token types apart without trying two tables.
   - Hashes are compared in constant time where a caller supplies the value (client
     secrets, PKCE, the introspection secret).
9. **Grants hold the chain.** Completing an authorization creates an `oauth_grants`
   row (user, client, resource, granted scopes). Its code, access tokens and refresh
   tokens point at it.
   - Revoking the chain sets `revoked_at` on the grant. That covers each of these
     cases:
     - reuse of a rotated refresh token;
     - reuse of an authorization code (OAuth 2.1 says tokens from a reused code
       should be revoked);
     - revoking a refresh token at the revocation endpoint.
   - A token is active only if it is unexpired, not itself revoked, and its grant is
     not revoked.
   - Revoking a single access token sets that token's own `revoked_at`.
10. **Lifetimes:**
    - access token: 1 hour;
    - refresh token: 30 days from last use;
    - authorization code: 5 minutes (OAuth 2.1 recommends at most 10; hosts exchange
      codes immediately);
    - authorization request (the gap between `/authorize` and the code, spent at
      Google and on the consent page): 10 minutes.
11. **Refresh behaviour:**
    - **Public clients:** the used refresh token gets `rotated_at`, and a new one is
      issued. Presenting a rotated token revokes the grant.
    - **Confidential clients:** the token's expiry moves to 30 days from now. The
      response omits `refresh_token`, which RFC 6749 allows, so the client keeps the
      one it has. We can't send it back because we hold only its hash.
    - A refresh request may ask for a narrower `scope`; that scope applies to the new
      access token only. It must match the grant's `resource` if it names one.

### Clients

12. **One `oauth_clients` table for both kinds**, with `kind` set to
    `metadata_document` or `dynamic`.
    - **CIMD clients:** the row is created on the first valid fetch. Its `client_id`
      is the document URL. It is refetched at `/authorize` when the stored copy is
      more than 1 hour old. The token endpoint never fetches and uses the stored
      copy.
    - A fixed 1-hour refresh is simpler than following HTTP cache headers, which the
      CIMD draft only recommends. Failed fetches are never stored.
13. **CIMD fetch rules** (from draft-ietf-oauth-client-id-metadata-document-03):
    - `https:` only;
    - no redirects followed, so any 3xx is refused;
    - `Accept: application/json`;
    - 5-second timeout, well under Claude's 10 seconds;
    - at most 5 KB read;
    - status 200 only.
    - Validation of the document:
      - its `client_id` must equal the URL, and must not be our own issuer;
      - `redirect_uris` must be a non-empty list;
      - it must allow `none` as the token endpoint auth method, since the draft forbids
        shared secrets for CIMD clients and we don't support `private_key_jwt`;
      - if `grant_types` is present it must include `authorization_code`.
    - A failure shows an error page. It never redirects to the client, as the draft
      requires.
14. **DCR** (`POST /register`, JSON):
    - **Accepted fields:**
      - `redirect_uris` (required): each is `https:`, or `http:` on a loopback host;
      - `token_endpoint_auth_method`: `none`, `client_secret_basic` or
        `client_secret_post`; the default is `client_secret_basic`, as RFC 7591 says;
      - `grant_types`: a subset of `authorization_code` and `refresh_token`;
      - `response_types`: `["code"]`;
      - `client_name` (optional).
    - Anything else is ignored.
    - **Response:** 201 with a generated `client_id`, plus `client_secret` (with
      `client_secret_expires_at: 0`) for confidential clients. The accepted metadata
      is echoed back.
15. **Redirect URIs match exactly, as the spec says.** Claude Code's CIMD lists
    port-less loopback URIs and expects any port (RFC 8252). Claude Code isn't one of
    the spec's hosts, so that is left for later and noted here only.

### Authorization flow

16. **`GET /authorize`:**
    - The client and `redirect_uri` are checked first. Failures show an error page
      and are never redirected.
    - Every other failure redirects to the client with `error`, `state` and `iss`.
      These failures include:
      - a `response_type` other than `code`;
      - a missing `code_challenge`, or a method other than `S256`;
      - an unknown `resource`, reported as `invalid_target`.
    - Scopes:
      - unknown scopes (e.g. `offline_access`, `openid`, which hosts add on their own)
        are dropped, not refused;
      - if no known scope remains, both are requested.
      - The token response's `scope` tells the client what it actually got.
    - **On success:**
      - store an `oauth_authorization_requests` row;
      - set an `lst_auth_request` cookie holding its handle (HttpOnly,
        `SameSite=Lax`, `Secure` when the issuer is HTTPS, path `/`, 10 minutes);
      - redirect to Google with that handle as `state`.
    - The Google PKCE verifier and nonce are kept in that row in plain form, because
      they are sent to Google. They live at most 10 minutes. The spec's "no plain
      text" rule covers our tokens and codes, which are hashed.
17. **`GET /callback/google`** requires the cookie to equal `state`. That ties the
    sign-in to the browser that started it and blocks login CSRF.
    - It finishes the Google sign-in, refusing an unverified email with
      `access_denied`.
    - It finds or creates the user:
      - lookup is by email, in lowercase as Google reports it;
      - an insert races against a concurrent sign-in using
        `on conflict (email) do nothing`, then a re-select.
    - Then it shows the consent page.
18. **Consent page:**
    - Shown on every authorization; nothing is remembered between them (Changes,
      item 6).
    - Server-rendered with `hono/html`, which escapes every interpolation.
    - It names the client mainly by host, as the CIMD draft and Claude's docs advise:
      the `client_id` host for CIMD, the redirect URI's host for DCR. `client_name` is
      shown only as "calls itself …", because any client can claim to be "Claude".
    - It lists the requested access. Read is fixed; write is a checkbox, ticked by
      default, shown only when write was requested.
    - `POST /consent` requires the form's hidden handle to equal the cookie. That,
      plus `SameSite=Lax`, stops cross-site posts.
    - **Approve:** issue a code for the granted scopes.
    - **Deny:** redirect with `access_denied`.
    - The page is served with `Content-Security-Policy` (`default-src 'none'`,
      `form-action 'self'` plus the redirect URI's origin, `frame-ancestors 'none'`)
      and `X-Frame-Options: DENY`. Clickjacking is the main risk to a consent page.
      Browsers check `form-action` against the redirect after the post too, so
      without the client's origin the answer never reaches it (Changes, item 9).
19. **Issuing a code** creates the grant and the code, deletes the authorization
    request, clears the cookie and redirects with `code`, `state` and `iss`. One
    helper builds every redirect back to the client, success or error, so `iss` can't
    be forgotten on any path.

### Token, revocation, introspection, metadata

20. **`POST /token`** takes form-urlencoded bodies (Claude requires it).
    - It authenticates the client by its registered method: `none` (the `client_id`
      parameter), `client_secret_basic` or `client_secret_post`.
    - Errors use RFC 6749's JSON shape, with `invalid_grant` for every bad, used,
      expired or revoked code or token.
    - A code is consumed with `update … where used_at is null returning`, so two
      concurrent requests can't both succeed.
    - Responses carry `Cache-Control: no-store`.
    - Each issue updates the client's `last_issued_at`, which the stale-data cleanup
      uses.
21. **`POST /revoke`** (RFC 7009) authenticates the client the same way. It revokes an
    access token by itself, or a refresh token's whole grant, and only if the token
    belongs to that client. It always answers 200, even for unknown tokens.
22. **`POST /introspect`** (RFC 7662) checks HTTP Basic credentials against
    `AUTH_INTROSPECTION_CLIENT_ID`/`SECRET`; anything else gets 401.
    - It introspects access tokens only. Refresh tokens and unknown, expired or
      revoked tokens answer `{ "active": false }`.
    - An active token answers `active`, `sub` (user ID as a string), `client_id`,
      `aud` (resource), `scope`, `exp`, `iat`, `iss` and `token_type: "Bearer"`.
23. **`introspectAccessToken(token, resource, config, options?)`** calls
    `config.issuer` + `/introspect` with `config`'s credentials. `config` comes from
    `loadIntrospectionConfig()`, once, at the caller's startup; the function itself
    never reads `process.env`. It uses the global `fetch`; tests pass `fetch` in
    options.
    - It returns `{ active: true, userId, clientId, scopes, expiresAt }` or
      `{ active: false, reason: "inactive" | "wrong_resource" }`.
    - It throws when the auth service is unreachable or refuses the credentials. The
      API can then answer 503 rather than 401.
24. **`GET /.well-known/oauth-authorization-server`** lists:
    - the issuer and the endpoints above;
    - `response_types_supported: ["code"]`;
    - `grant_types_supported: ["authorization_code", "refresh_token"]`;
    - `code_challenge_methods_supported: ["S256"]`;
    - the three token-endpoint auth methods (for token and revocation);
    - `introspection_endpoint_auth_methods_supported: ["client_secret_basic"]`;
    - `scopes_supported: ["shows:read", "shows:write"]`;
    - `client_id_metadata_document_supported: true`;
    - `authorization_response_iss_parameter_supported: true`.

    `offline_access` is not listed, because refresh tokens are always issued. The
    issuer has no path, so the address is at the root.

### Housekeeping

25. **`cleanStaleAuthDataFromDatabase(db, now)` deletes stale rows.** The server runs it at start and then every
    hour, on an `unref`'d interval, so no external scheduler is needed. It deletes:
    - expired authorization requests;
    - codes 1 day past expiry, kept that long so reuse is still detected;
    - expired access tokens;
    - refresh tokens past `expires_at`, so rotated ones stay until they would have
      expired, as the spec notes;
    - grants left with no tokens or codes;
    - **DCR clients:**
      - never issued a token (`last_issued_at` null) and older than 24 hours;
      - or issued before, with no live refresh token, and `last_issued_at` more than
        30 days ago.
26. **Logging** writes only method, path (never the query string, which carries codes
    and `state`), status and duration. No request bodies are logged. A small
    middleware of our own does this, rather than Hono's logger.

## Schema

All new tables live in `packages/db/src/schema/oauth-*.ts`, one file per table, with
relations in `relations.ts`, created by migration `0002_auth_flow`. That migration also
created `oauth_consents`, which `0003_drop_oauth_consents` removes (Changes, item 6).
Every foreign key cascades on delete, so deleting a user or a client removes its auth
rows. The spec lists four tables; the plan adds `oauth_authorization_requests`
(decision 16) and `oauth_grants` (decision 9). Both are part of how, not what.

<schema-outline>

| Table                          | Columns (all `NOT NULL` unless marked null)                                                                                                                                                                                                                                                     | Constraints / indexes                               |
| ------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------- |
| `oauth_clients`                | `id`, `client_id` text, `kind` `oauth_client_kind`, `name` text null, `redirect_uris` text[], `token_endpoint_auth_method` `oauth_client_auth_method`, `secret_hash` text null, `metadata_fetched_at` timestamptz null, `last_issued_at` timestamptz null, `created_at` timestamptz default now | `client_id` unique                                  |
| `oauth_authorization_requests` | `id`, `handle_hash` text, `client_id` → oauth_clients, `redirect_uri` text, `state` text null, `code_challenge` text, `resource` text, `scopes` text[], `google_code_verifier` text, `google_nonce` text, `user_id` → users null, `expires_at` timestamptz, `created_at`                        | `handle_hash` unique                                |
| `oauth_grants`                 | `id`, `client_id` → oauth_clients, `user_id` → users, `resource` text, `scopes` text[], `revoked_at` timestamptz null, `created_at`                                                                                                                                                             | index `user_id`, `client_id`                        |
| `oauth_authorization_codes`    | `id`, `code_hash` text, `grant_id` → oauth_grants, `redirect_uri` text, `code_challenge` text, `expires_at`, `used_at` null, `created_at`                                                                                                                                                       | `code_hash` unique; index `grant_id`                |
| `oauth_access_tokens`          | `id`, `token_hash` text, `grant_id` → oauth_grants, `scopes` text[], `expires_at`, `revoked_at` null, `created_at`                                                                                                                                                                              | `token_hash` unique; index `grant_id`, `expires_at` |
| `oauth_refresh_tokens`         | `id`, `token_hash` text, `grant_id` → oauth_grants, `expires_at`, `rotated_at` null, `revoked_at` null, `created_at`                                                                                                                                                                            | `token_hash` unique; index `grant_id`, `expires_at` |

Enums: `oauth_client_kind` (`metadata_document | dynamic`) and
`oauth_client_auth_method` (`none | client_secret_basic | client_secret_post`). Foreign
keys to `oauth_clients` reference its integer `id`; `client_id` is the public
identifier. Model types are exported as `OAuthClient`, `OAuthGrant` and so on, each
with a `New…` type.

</schema-outline>

`packages/db` holds these tables, but only the auth service writes them: the db rules
say so.

**`created_at` on every table** (Changes, item 5). The eight spec 001 tables (`users`,
`venues`, `artists`, `genres`, `artist_genres`, `shows`, `acts`, `show_audience`) get
`createdAt()` from `columns.ts`: `timestamptz NOT NULL DEFAULT
now()`, set by the database, never by callers. It goes in a new migration,
`0004_created_at`, rather than into `0002_auth_flow`, because 0002 is already applied
to the local database and the db rules forbid editing an applied migration.
`ADD COLUMN … DEFAULT now()` stamps existing rows with the time the migration runs, not
when they were really added; there is no real data yet. The spec 001 tables don't get
`updated_at`: keeping it right on every write needs a database trigger, which is a
separate decision.

## Steps

- [x] **1. Workspace.** Create the package with dependencies (`hono`,
      `@hono/node-server`, `openid-client`, `undici`, `zod`, `ipaddr.js`,
      `@live-show-tracker/db`; dev `vitest`) and its tsconfigs (`src`, `test`,
      `scripts`). Add it to the root workspaces. Add the root scripts `auth:dev`
      and `auth:start`. Bump `engines` to `>=22.19`. Run `npm install`.
      _Files:_ `packages/auth/package.json`, `packages/auth/tsconfig.json`,
      `packages/auth/test/tsconfig.json`, `packages/auth/vitest.config.ts`,
      `package.json`, `package-lock.json`
- [x] **2. Schema and migration.** Add the seven tables, two enums, relations and
      model types. Run `npm run db:generate -- --name auth_flow` and review the SQL:
      cascades, uniques, indexes, and nothing touching existing tables. Run
      `npm run db:migrate` and `npm run build`. Add the user-delete cascade to the
      db delete-rules test.
      _Files:_ `packages/db/src/schema/oauth-*.ts` (new, 7),
      `packages/db/src/schema/columns.ts` (`createdAt` helper),
      `packages/db/src/schema/relations.ts`, `packages/db/src/schema.ts`,
      `packages/db/src/models.ts`, `packages/db/drizzle/0002_auth_flow.sql`,
      `packages/db/drizzle/meta/*`, `packages/db/test/constraints.test.ts`
- [x] **3. Foundations.** Add config parsing; secrets (generate, hash, constant-time
      compare); PKCE check; scopes (parse, drop unknown, default to both);
      resources (canonical URL, allowlist, default); the client-redirect helper that
      always adds `iss`; OAuth error responses; and the logging middleware. Write
      unit tests for config, scopes and resources.
      _Files:_ `packages/auth/src/config.ts`, `src/oauth/secrets.ts`,
      `src/oauth/pkce.ts`, `src/oauth/scopes.ts`, `src/oauth/resources.ts`,
      `src/oauth/responses.ts`, `src/logging.ts`, `test/config.test.ts`,
      `test/oauth-primitives.test.ts`
- [x] **4. Clients.** Add the safe fetcher (undici Agent with a lookup filter that
      allows only `unicast` addresses) and CIMD fetch, validation and caching. Add
      `POST /register` and client lookup with authentication by registered method.
      Write tests: the address filter, with a fake DNS resolver; the fetch rules,
      with undici's `MockAgent`; DCR.
      _Files:_ `src/clients/safe-fetch.ts`, `src/clients/metadata-document.ts`,
      `src/clients/dynamic-registration.ts`, `src/clients/clients.ts`,
      `src/routes/register.ts`, `test/safe-fetch.test.ts`,
      `test/metadata-document.test.ts`, `test/registration.test.ts`
- [x] **5. Google and users.** Add the sign-in interface (now `SignInProvider`), its `openid-client`
      implementation, and `findOrCreateUser`. Write test helpers: a fake Google, a
      test clock, a test database (memory, migrated, auth tables emptied between
      tests) and a `flow` driver that carries cookies through `app.request()`.
      _Files:_ `src/google.ts`, `src/users.ts`, `test/helpers/*.ts`
- [x] **6. Authorization flow.** Add `GET /authorize`, `GET /callback/google`, the
      consent page, `POST /consent` and code issuance. Write the flow tests.
      _Files:_ `src/app.ts`, `src/routes/authorize.ts`,
      `src/routes/google-callback.ts`, `src/routes/consent.ts`,
      `src/pages/consent.ts`, `src/pages/error.ts`, `src/grants/codes.ts`,
      `src/grants/consents.ts`, `test/authorize.test.ts`, `test/consent.test.ts`,
      `test/users.test.ts`
- [x] **7. Tokens.** Add `POST /token` for both grant types, with rotation, reuse
      detection and confidential-client sliding expiry. Write the token tests.
      _Files:_ `src/routes/token.ts`, `src/grants/tokens.ts`,
      `test/token.test.ts`, `test/refresh.test.ts`
- [x] **8. Revocation, introspection, metadata.** Add the three endpoints. Write tests.
      _Files:_ `src/routes/revoke.ts`, `src/routes/introspect.ts`,
      `src/routes/metadata.ts`, `test/revoke.test.ts`, `test/introspect.test.ts`,
      `test/metadata.test.ts`
- [x] **9. The exported helper.** Add `introspectAccessToken` and the package entry.
      Test it against the app through an injected `fetch`.
      _Files:_ `src/introspect-access-token.ts`, `src/index.ts`,
      `test/introspect-access-token.test.ts`
- [x] **10. Stale-data cleanup and server.** Add `cleanStaleAuthDataFromDatabase()`,
      plus `server.ts`, which validates config, serves, and runs the cleanup at start
      and hourly. Close the database on SIGINT and SIGTERM. Test the cleanup rules
      with a controlled clock.
      _Files:_ `src/clean-stale-auth-data.ts`, `src/server.ts`,
      `test/clean-stale-auth-data.test.ts`
- [x] **11. Manual-flow script and docs.** Write `scripts/try-flow.ts`: it
      registers by DCR with a loopback redirect, prints the authorize URL, receives
      the callback on its own port, exchanges the code, then calls
      `introspectAccessToken` and prints the user. Add the new variables to
      `.env.example` and write the auth rules file. In the README, add the auth
      service to the diagram and package list, and a setup section (the Google OAuth
      client, the redirect URI `<issuer>/callback/google`, the variables,
      `npm run auth:dev`). In CLAUDE.md, describe two workspaces, add the auth
      commands and change the Node version to ≥ 22.19; the db rules note that
      `packages/db` holds the auth tables.
      _Files:_ `packages/auth/scripts/try-flow.ts`,
      `packages/auth/scripts/tsconfig.json`, `.env.example`,
      `.claude/rules/auth.md` (new), `.claude/rules/db.md`, `README.md`, `CLAUDE.md`
- [x] **12. Verify.** Check every acceptance criterion as described below. Then write
      CHANGELOG.json and run `/review-impl`.
- [x] **13. No remembered consent** (Changes, item 6). Delete
      `oauth-consents.ts` and its export, relations and model types. Run
      `npm run db:generate -- --name drop_oauth_consents` and review the SQL: only the
      `DROP TABLE`. Run `npm run db:migrate` and `npm run build`. In the auth package,
      delete `src/grants/consents.ts`, show the consent page after every sign-in and
      stop saving the choice. Update the consent and cascade tests, the db rules and
      the verification row. Re-run the checks, then update CHANGELOG.json and the
      review page.
      _Files:_ `packages/db/src/schema/oauth-consents.ts` (deleted),
      `packages/db/src/schema.ts`, `packages/db/src/schema/relations.ts`,
      `packages/db/src/models.ts`, `packages/db/drizzle/0003_drop_oauth_consents.sql`,
      `packages/db/drizzle/meta/*`, `packages/db/test/constraints.test.ts`,
      `packages/auth/src/grants/consents.ts` (deleted),
      `packages/auth/src/routes/google-callback.ts`,
      `packages/auth/src/routes/consent.ts`, `packages/auth/test/consent.test.ts`,
      `packages/auth/test/helpers/database.ts`, `.claude/rules/db.md`,
      `specs/002-auth-flow/CHANGELOG.json`
- [ ] **14. `created_at` on every table** (Changes, item 5). Add
      `createdAt: createdAt()` to the eight spec 001 tables. Run
      `npm run db:generate -- --name created_at` and review the SQL: only
      `ADD COLUMN`s. Run `npm run db:migrate` and `npm run build`. Add the structure
      test below, and fix any test that compares whole rows. In the db rules, move the
      `created_at` line from the auth section to the schema rules. Re-run the checks,
      fill in the new verification row, and update CHANGELOG.json and the review page.
      _Files:_ `packages/db/src/schema/{users,venues,artists,genres,artist-genres,shows,acts,show-audience}.ts`,
      `packages/db/drizzle/0004_created_at.sql`, `packages/db/drizzle/meta/*`,
      `packages/db/test/migrations.test.ts`, `.claude/rules/db.md`,
      `specs/002-auth-flow/CHANGELOG.json`

## Tests

Each test protects a decision of ours. Postgres and the libraries are not retested.
The db structure test already derives the new tables from `schema.ts`, so it covers
their columns, nullability, constraints and indexes automatically.

<test-list>

- **Config:** a missing variable fails, naming it (all of them at once);
  `loadIntrospectionConfig` needs only its three; an `http:` issuer that
  isn't localhost fails; `AUTH_RESOURCES` parses and its first entry is the default.
- **Primitives:** unknown scopes are dropped and an empty request means both; PKCE
  S256 accepts the right verifier and refuses a wrong one; a resource not on the
  allowlist is refused and a missing one gets the default.
- **Address filter:** private, loopback, link-local, unique-local and IPv4-mapped
  private addresses are refused; a hostname resolving to any of them is refused, as
  is one resolving to a mix of public and private; a public address passes.
- **CIMD fetch** (MockAgent):
  - refused: `http:`, a 3xx, a non-200, a body over 5 KB, a `client_id` mismatch, our
    own issuer as `client_id`, no `none` auth method;
  - a valid document creates a client row;
  - a copy under 1 hour old is not refetched; an older one is.
- **DCR:** a public and a confidential registration (the secret is returned once and
  stored hashed); a non-HTTPS, non-loopback redirect URI is refused.
- **Authorize:** for each of these, an error page with no redirect: an unknown
  client, a bad CIMD document, a redirect URI that isn't registered. For each of
  these, a redirect carrying `error`, `state` and `iss`: a missing PKCE challenge,
  `plain`, an unknown resource. A Google callback whose cookie doesn't match `state`
  is refused. An unverified Google email redirects with `access_denied`.
- **Users:** an existing email reuses the row; a new email creates one row, named by
  Google's name or by the email prefix.
- **Consent:** every authorization shows the page, a repeat for the same client
  included; unticking write gives a `shows:read`-only token; deny redirects with `access_denied`; a post without the
  matching cookie is refused. The page's `form-action` allows the client's redirect
  origin (the `http:` scheme for `[::1]`, nothing for a host CSP would misread);
  error pages allow `'self'` only.
- **Full flow:** a CIMD client and a DCR client each go from `/authorize` to tokens,
  and the success redirect carries `iss`.
- **Token:** refused: a wrong or missing PKCE verifier, an expired code, a code used
  by another client, a mismatched `redirect_uri`, a client authenticated by the
  wrong method. A reused code is refused and revokes the tokens from its first use.
- **Refresh:**
  - public: rotates, and reusing an old token revokes the grant and its access
    tokens;
  - confidential: keeps the token and slides its expiry;
  - an expired or revoked refresh token gets `invalid_grant`;
  - a narrower scope applies to the new access token.
- **Revoke:** revoking an access token makes it inactive at once; revoking a refresh
  token revokes the grant's access tokens; another client's token is untouched; an
  unknown token still answers 200.
- **Introspect:** a valid token answers with its fields; expired, revoked, unknown
  and refresh tokens answer `active: false`; no or wrong credentials get 401.
- **Helper:** active and correct resource returns user and scopes; another resource
  returns `wrong_resource`; an inactive token returns `inactive`; refused
  credentials throw.
- **Metadata:** the document lists everything in decision 24;
  `/.well-known/openid-configuration` is 404.
- **Stale-data cleanup:** each deletion rule in decision 25 runs at its boundary and not before.
- **Plain text:** after a full flow, no column in any auth table contains the issued
  code, access token or refresh token.
- **db:** deleting a user removes their grants, tokens and authorization requests (`ON DELETE` behaviour).
- **db, `created_at`:** every table in `schema.ts` has a required `created_at` with a
  default, checked by one schema-derived test in `migrations.test.ts`, so a future
  table without it fails.

</test-list>

## Verifying the acceptance criteria

Checked 2026-12-07. From the root: `npm run build`, `npm run typecheck`,
`npm run lint` and `npm run format:check` pass; `npm test` passes 42 db tests and 140
auth tests (16 files). Re-checked 2026-12-08 after step 13: the same commands pass, with
41 db tests (the per-table structure test has one table fewer) and 140 auth tests. Test files below are in `packages/auth/test/` unless named
otherwise.

| SPEC.md criterion                                                                                                                                                          | Verified by                                                                                                                                                                                                                                                                                                                                 | Result                                      |
| -------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------- |
| Discovery metadata names the endpoints, `S256` only, both scopes, grant types, CIMD and `iss` support; nothing at `/.well-known/openid-configuration`                      | `metadata.test.ts` (whole document compared; 404 for OpenID discovery). Also the real server: `node packages/auth/src/server.ts` on port 4321, then `curl` both addresses (200 with the document, 404).                                                                                                                                     | Pass                                        |
| Every authorization response, success or error, carries `iss`                                                                                                              | `authorize.test.ts` (each error redirect, Google cancel, unverified email, success), `consent.test.ts` (deny), `oauth-primitives.test.ts` (`clientRedirectUrl`)                                                                                                                                                                             | Pass                                        |
| A CIMD client and a DCR client each complete the flow with PKCE against a stubbed Google, ending with an access token and a refresh token                                  | `token.test.ts` ("a DCR public client gets…", "a metadata document client gets tokens"), with the fake provider from `helpers/fake-sign-in-provider.ts`                                                                                                                                                                                     | Pass                                        |
| Refused: missing or wrong PKCE verifier, unregistered redirect URI, reused or expired code, CIMD `client_id` not matching its URL, unverified Google email, denied consent | `token.test.ts` (verifier, reuse, expiry), `authorize.test.ts` (redirect URI, invalid CIMD document, unverified email), `metadata-document.test.ts` (`client_id` mismatch), `consent.test.ts` (deny)                                                                                                                                        | Pass                                        |
| CIMD metadata isn't fetched from private, loopback or link-local addresses (including a public hostname resolving to one) or over plain HTTP; a redirect is refused        | `safe-fetch.test.ts`: address filter (IPv4, IPv6, IPv4-mapped), the lookup refusing private and mixed answers, IP literals and `http:` refused before connecting, `localhost` refused through the real undici connection path, a 302 returned unfollowed; `metadata-document.test.ts`: a non-200 (the redirect) or unsafe target is refused | Pass                                        |
| An existing email reuses its row; a new email creates exactly one row, named as required                                                                                   | `users.test.ts` (case-insensitive match; one row after two sign-ins; Google name, else email local part)                                                                                                                                                                                                                                    | Pass                                        |
| Consent: every authorization shows the page, a repeat for the same client included; unticking write gives `shows:read` only                                                | `consent.test.ts` (a repeat shows the page; reconnecting with write unticked gives the new grant read only)                                                                                                                                                                                                                                 | Pass                                        |
| Refresh: public rotates and reuse revokes the chain and its access tokens; confidential keeps its token; expired or revoked gives `invalid_grant`                          | `refresh.test.ts`; that the chain's access tokens go inactive: `introspect.test.ts` ("an access token whose grant was revoked…")                                                                                                                                                                                                            | Pass                                        |
| Revoking an access token makes it inactive at once; revoking a refresh token ends it and its access tokens                                                                 | `revoke.test.ts`                                                                                                                                                                                                                                                                                                                            | Pass                                        |
| Introspection: `active: true` with user, client, resource, scopes and expiry; `active: false` for expired, revoked or unknown; callers without valid credentials refused   | `introspect.test.ts`                                                                                                                                                                                                                                                                                                                        | Pass                                        |
| `introspectAccessToken` returns user and scopes; fails for inactive or other-resource tokens                                                                               | `introspect-access-token.test.ts` (also: refused credentials and an unreachable service throw `IntrospectionError`)                                                                                                                                                                                                                         | Pass                                        |
| Unused DCR clients deleted on schedule                                                                                                                                     | `clean-stale-auth-data.test.ts` (24-hour and 30-day rules at their boundaries; a client with a live refresh token and metadata document clients kept)                                                                                                                                                                                       | Pass                                        |
| No code or token in plain text in the database                                                                                                                             | `plain-text.test.ts`: after registration, a pending request, a code exchange and a refresh, no secret (or a 23-character piece of one) appears anywhere in the auth tables. Inspection in Drizzle Studio after the manual run: **pending**, with the manual check below.                                                                    | Test passes; inspection pending             |
| Manual: a real Google sign-in in a browser ends with a token `introspectAccessToken` accepts                                                                               | Needs a Google OAuth client in `.env` (README, "Running the auth service"), then `npm run auth:dev` and `npm run try-flow -w @live-show-tracker/auth`.                                                                                                                                                                                      | **Pending: needs your Google OAuth client** |
| Every table has a `created_at` column the database fills on insert                                                                                                         | `packages/db/test/migrations.test.ts`                                                                                                                                                                                                                                                                                                       | **Pending: step 13**                        |
| `build`, `typecheck`, `lint`, `test`, `format:check` pass                                                                                                                  | Run from the root                                                                                                                                                                                                                                                                                                                           | Pass                                        |

## Changes

Items 1–4 were found while building (2026-12-07) and don't change what SPEC.md asks
for. Items 5 and 6 do, with the user's agreement. Items 7–9 came after the build
and don't. Item 10 came from the user's review; it changes SPEC.md's introspection
export, with the user's agreement.

1. **`drizzle-orm` is a direct dependency of `@live-show-tracker/auth`.** The plan's
   dependency list left it out, but the auth code builds its own queries (`eq`, `and`,
   …) and must not rely on the copy hoisted from `packages/db`. _File:_
   `packages/auth/package.json`.
2. **More, smaller source files than the step list named.** Shared pieces got their
   own files: `src/deps.ts` (`AuthDeps`), `src/lifetimes.ts` (every duration in one
   place), `src/oauth/redirect-uris.ts`, `src/grants/authorization-requests.ts`
   (request rows and the cookie), `src/routes/complete.ts` (the code and error
   redirects shared by the callback and consent), `src/routes/form.ts` (form bodies)
   and `src/pages/layout.ts` (headers and markup every page shares). Test helpers:
   `test/helpers/deps.ts`, `fake-google.ts`, `flow.ts`. The no-plain-text test is its
   own file, `test/plain-text.test.ts`.
3. **Details the plan didn't spell out, settled by the standards:**
   - `/authorize` may leave out `redirect_uri` when the client registered exactly one
     (RFC 6749 §3.1.2.3); a request that repeats any parameter is shown an error
     page rather than redirected (§3.1).
   - Cancelling at Google returns `access_denied`; a failed exchange with Google
     returns `server_error`.
   - Unticking write on a request that asked for write only leaves nothing to grant,
     so it is treated as a denial (`access_denied`).
   - The code exchange checks everything (client, PKCE, redirect URI, resource)
     before spending the code, so a wrong verifier or another client can't burn a
     code the real client still needs.
4. **`npm run try-flow -w @live-show-tracker/auth`** runs the manual-flow script
   (type-checked first, like the other scripts).
5. **`created_at` on every table (2026-12-08, SPEC.md changed).** Only the auth tables
   had it. The user asked for it on every table, as a note in this spec rather than a
   spec of its own: SPEC.md gained a storage requirement and an acceptance criterion.
   This reverses spec 001's "no `createdAt`" (its PLAN.md, decision 6), which only
   left it out because spec 001 didn't ask for it. The how is in the schema section;
   the work is step 14.
6. **No remembered consent (2026-12-08, SPEC.md changed).** A stored approval skipped
   the consent page whenever it covered the request, so a user who had granted write
   could never drop to read-only: reconnecting skipped straight through. Connecting
   is rare (refreshes do the rest), so the page now shows on every authorization, and
   `oauth_consents` is gone, with `src/grants/consents.ts`. The table is dropped by a
   new migration, `0003_drop_oauth_consents`, because `0002_auth_flow` is already
   applied to the local database. Older grants keep their scopes until the host
   revokes them or they expire; changing or revoking them from our side belongs to a
   future connected-apps page in the web app. The work is step 13.
7. **No `AUTH_PORT` (2026-12-08).** It repeated the port already in `AUTH_ISSUER_URL`.
   The service now listens on the issuer's port, or the scheme's default when the URL
   names none (80 for http, 443 for https). A deployment behind a TLS-terminating
   proxy, where the public port and the listen port differ, will need an override;
   that belongs to whichever spec covers deployment. _Files:_ `src/config.ts`,
   `test/config.test.ts`, `.env.example`.
8. **Local ports from 7469 (2026-12-08).** The project's services take consecutive
   local ports starting at 7469 ("SHOW" on a phone keypad), as CLAUDE.md lists: the
   auth service's default issuer moves from `http://localhost:4000` to
   `http://localhost:7469`, and the default resource from
   `http://localhost:4100/mcp` to the MCP server's `http://localhost:7471/mcp`.
   _Files:_ `src/config.ts`, `src/introspect-access-token.ts`, `scripts/try-flow.ts`,
   `test/config.test.ts`, `test/helpers/deps.ts`, `.env.example`, `README.md`.
9. **The consent page's `form-action` allows the client's redirect origin
   (2026-12-08).** Found with `try-flow`: Chrome applies `form-action` to the
   redirects that follow a form post, so with `'self'` alone it blocked the 303 from
   `POST /consent` to the client (Allow and Deny alike). The server had already spent
   the request, so a second click showed "This sign-in has expired…". Every chat host
   was affected, since a redirect URI is always another origin; `app.request()` tests
   don't enforce CSP, so they passed. The consent page now allows `'self'` plus the
   request's redirect URI origin, which is where the server sends the browser anyway.
   CSP can't name an IPv6 host, so the loopback `[::1]` gets the `http:` scheme; a
   host with characters CSP would misread (`;`, `'`, `,`, which survive URL parsing)
   gets nothing, so a redirect URI can't add to the policy. Error pages keep `'self'`
   alone. Checked in Chromium with a scratch server: blocked before, followed after,
   for `127.0.0.1` and (as `http:`) `[::1]`. _Files:_ `src/pages/layout.ts`,
   `src/pages/consent.ts`, `test/consent.test.ts`.
10. **First review pass (2026-12-11, SPEC.md changed).** The user's review of the
    built code asked for these; none changes the flow's behaviour.
    - **No configuration fallbacks.** `AUTH_ISSUER_URL` and `AUTH_RESOURCES` are
      required like the other four; a missing `.env` value fails at startup instead
      of quietly pointing at localhost. `loadConfig` is now `loadAuthConfig`.
    - **`introspectAccessToken` takes its config** (`IntrospectionConfig`) as an
      argument instead of reading `process.env`. It comes from
      `loadIntrospectionConfig()` (`src/introspection-config.ts`), which checks only
      the issuer and the introspection pair: the API/MCP server has no Google secrets,
      so it can't run `loadAuthConfig()`. `loadAuthConfig()` reuses the same checks.
      `isLocalHost` moved to `src/local-host.ts`, which both config files and
      redirect-URI checks use. SPEC.md's validation section names the new signature.
    - **`DatabaseClient`** is exported from `@live-show-tracker/db` beside
      `Database`, replacing the auth package's `Db` and the db tests' `Client`.
    - **A provider-neutral sign-in interface.** `SignInProvider`, `SignInIdentity` and
      `SignInSecrets` (`src/sign-in-provider.ts`) replace `GoogleSignIn`,
      `GoogleIdentity` and `GoogleSignInSecrets`; `createGoogleSignIn` implements it.
      `AuthDeps.google` is `AuthDeps.signIn`; the test fake is `FakeSignInProvider`
      in `test/helpers/fake-sign-in-provider.ts`. `/callback/google` stays Google's.
    - **Routes as handlers.** Each route file exports an `AuthHandler` instead of a
      `mountX(app, deps)`; `app.ts` is the route table, and a middleware sets
      `c.set("deps", deps)`. Module-level `app`/`deps` singletons were considered and
      rejected: every test file builds its own app on its own database, fake
      provider and clock. Tests type the app as `AuthApp`.
    - **Clearer names.** `sweep` is `cleanStaleAuthDataFromDatabase` in
      `src/clean-stale-auth-data.ts` (its test `test/clean-stale-auth-data.test.ts`).
      Lookup helpers follow `find<Type>By<Field>`, now in CLAUDE.md:
      `findUserByEmail`, `findOAuthClientByClientId`, `findPendingRequestByHandle`.
    - **`.env` loading.** The auth npm scripts (`dev`, `start`, `try-flow`) pass
      `node --env-file-if-exists=../../.env`, so `server.ts` and `try-flow.ts` no
      longer work out the repo root. CLAUDE.md's convention says so;
      `drizzle.config.ts` and `packages/db/scripts/` keep `process.loadEnvFile`, as
      they need the repo root anyway.
    - **BACKLOG-001.** README backlog items get IDs. The workspace split now says the
      introspection client becomes its own library package, so the auth workspace
      splits in two; `src/index.ts` and `src/introspect-access-token.ts` point at it.
