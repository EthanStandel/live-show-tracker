---
id: "002"
name: auth-flow
---

# 002: Auth flow

## Goal

Chat hosts (Claude, ChatGPT, Gemini) should be able to connect to Live Show Tracker on a
user's behalf: the user signs in with Google from inside the chat, and the host comes
away with a token that the upcoming API/MCP server will accept as that user.

This task builds that piece on its own: a new `auth` workspace, a standalone
authorization server that follows the OAuth standards the hosts expect. It runs the
sign-in, finds or creates the user in the `users` table by their email, issues tokens,
and validates them for the API/MCP server, which will call it on every request once it
exists.

## Requirements

### Service and standards

- A new npm workspace, `auth`, that runs as its own HTTP service and uses
  `@live-show-tracker/db` for all data access.
- It acts as an OAuth 2.1 authorization server as the current MCP authorization spec
  describes it, so a chat host can discover it and complete sign-in with no per-host
  setup:
  - publishes its metadata at the standard discovery address (RFC 8414), and nowhere
    else (no OpenID Connect discovery);
  - runs the authorization code flow with PKCE, `S256` only, and rejects any redirect
    URI the client didn't register (exact match);
  - adds its issuer as the `iss` parameter to every authorization response, success or
    error, and advertises that it does (RFC 9207), so a client can tell which server a
    code came from;
  - binds every token to the resource it was requested for (the future API/MCP server's
    URL, RFC 8707), so it can't be replayed against another service.

### Client registration

- Chat hosts register in either of two ways:
  - **Client ID Metadata Documents** (the client ID is an HTTPS URL to the client's own
    metadata), which the MCP spec prefers and ChatGPT uses. Fetching a client's
    metadata must not reach anything but the public internet: only HTTPS URLs whose
    host resolves to a public address, no redirects followed, and limits on response
    size and time;
  - **Dynamic Client Registration** (RFC 7591), which the Gemini app requires. The MCP
    spec deprecated it on 2026-07-28 but keeps it for at least 12 months.
- Clients entered by hand (client ID and secret in configuration) are not supported, so
  Gemini Enterprise can't connect yet.
- Unused dynamically registered clients are deleted: after 24 hours if they never
  received a token, and after 30 days with no valid refresh token.

### Sign-in, user and consent

- The authorize step sends the user to Google to sign in, and accepts only a Google
  account whose email Google reports as verified.
- The user is looked up in `users` by that verified email; if none matches, a new user
  is created with Google's display name as `username`, or the part of the email before
  `@` when Google gives no name.
- **Consent.** Before a client gets a token, the user approves it on a consent page
  served by the auth service, naming the client and what it will be able to do. The
  user can untick write access to grant read only, or deny.
- Every authorization shows the consent page, a repeat for the same client included.
  Approvals aren't remembered, so a user can change what a client may do (drop write
  access, say) by connecting it again.

### Scopes

- Two scopes: `shows:read` and `shows:write`, both covering only the signed-in user's
  own data. A request that names no scope asks for both.
- A token never carries or grants access to any user other than the one who signed in.

### Tokens

- Access and refresh tokens are **opaque**: random strings that mean nothing on their
  own, checked only by asking the auth service. Revoking one takes effect at once, and
  token security relies on no public-key cryptography, so a quantum computer gains an
  attacker nothing against them.
- **Access tokens** carry, on the server side, the user, the client, the resource
  (audience) and the granted scopes. They expire 1 hour after issue.
- **Refresh tokens** are issued with every access token and last 30 days from their
  last use. Clients without a secret (public clients) get a new refresh token on each
  use, and reusing an old one revokes that whole chain, with the access tokens issued
  from it. Clients with a secret (confidential clients) keep the same refresh token.
  A Google guide asks that refresh tokens not rotate, but it is unclear whether it
  covers the Gemini app, and how the Gemini app registers is undocumented (Gemini CLI
  and Claude register as public clients). The rule stays as the MCP spec requires; the
  API/MCP spec checks the Gemini app's real registration and refresh behavior and
  reopens this rule if rotation breaks it.
- **Revocation.** An RFC 7009 endpoint, which chat hosts call when a user disconnects,
  revokes an access token, or a refresh token together with the access tokens issued
  from it.

### Validation

- **Introspection** (RFC 7662): the API/MCP server sends a token to the auth service and
  gets back whether it is active and, if so, its user, client, resource, scopes and
  expiry. An expired, revoked or unknown token is reported as inactive.
- Only our own services may introspect: the caller authenticates with a client ID and
  secret from the root `.env`, sent with HTTP Basic auth. Any other caller is refused.
- The auth workspace exports `introspectAccessToken(token, resource, config)` for the
  API/MCP server, with `loadIntrospectionConfig()`, which reads the auth service's URL
  and those credentials from the environment (all required, so the API fails at
  startup without them). It calls the introspection endpoint with those credentials,
  checks that the token is active and was issued for the given resource, and returns
  the user ID and scopes or a clear failure. It does not cache: every call is checked live.

### Storage and configuration

- The new tables (clients, authorization codes, access tokens, refresh tokens) go in
  `packages/db` through its migrations, under that package's schema rules.
  Deleting a user deletes their auth rows.
- Every table, the existing spec 001 tables included, records when each row was
  inserted (`created_at`).
- No secret is stored or logged in plain text: authorization codes, access tokens and
  refresh tokens are stored only in a form that can't be used if the database leaks.
- Configuration (Google client ID and secret, the service's public issuer URL, the
  introspection caller's client ID and secret) comes from the root `.env`, with each variable listed in
  `.env.example`.

<host-oauth-findings>

Researched 2026-12-07 from each host's docs; planning re-checks them.

- **MCP spec 2026-07-28:** CIMD SHOULD, DCR MAY (deprecated). The AS offers RFC 8414 or
  OIDC discovery and must list `code_challenge_methods_supported`. Clients send
  `resource` on both the authorize and token requests. Refresh tokens MUST rotate for
  public clients. RFC 9207 `iss` is a SHOULD.
- **Claude:** CIMD (only if the metadata lists `client_id_metadata_document_supported`
  and `none` in `token_endpoint_auth_methods_supported`), otherwise DCR. Redirect:
  `https://claude.ai/api/mcp/auth_callback`, plus loopback on any port for Claude Code.
  The token endpoint must accept form-urlencoded requests. Claude refreshes on a 401
  and up to 5 minutes before expiry, and expects `invalid_grant`. Requests time out
  after 10 seconds.
- **ChatGPT:** prefers CIMD (`https://chatgpt.com/oauth/…/client.json`), DCR also
  supported. Sends `resource`. Its redirect depends on whether RFC 9207 `iss` is
  supported, and if `iss` support is advertised it is enforced.
- **Gemini app:** requires DCR (`registration_endpoint` must be present). Google's
  guide, written for its Connected Apps platform, says refresh tokens must not rotate;
  which Gemini products it covers is unconfirmed. Redirects are on
  `oauth-redirect.googleusercontent.com`. Gemini CLI registers as a public client
  (`token_endpoint_auth_method: none`).

</host-oauth-findings>

## Out of scope

- The API/MCP server itself, including its Protected Resource Metadata (RFC 9728) and
  the `401 WWW-Authenticate` response that points hosts at this server: the next spec.
- Connecting real chat hosts end to end; that is checked in the API/MCP spec.
- Clients registered by hand (Gemini Enterprise).
- Signed (JWT) access tokens and the signing keys they would need.
- Caching introspection results; the API/MCP spec can add it if load calls for it.
- Linking users by Google's permanent account ID; users are matched by email only.
- The web app's own Google sign-in and session handling.
- Any UI for users to see or revoke connected chat hosts.
- Sign-in providers other than Google, and passwords.
- Authorization rules for individual records ("users can only edit their own data" is
  enforced by the API/MCP server from the user and scopes the token carries).
- Deployment, public HTTPS hosting and rate limiting.

## Acceptance criteria

- [ ] The discovery metadata names the authorization, token, registration, revocation
      and introspection endpoints, `S256` as the only PKCE method, both scopes, the supported
      grant types, CIMD support and `iss` support; nothing is served at
      `/.well-known/openid-configuration`.
- [ ] Every authorization response, success or error, carries `iss` equal to the
      advertised issuer (automated test).
- [ ] Against a stubbed Google, a client registered by CIMD and one registered by DCR
      each complete the authorization code flow with PKCE, ending with an access token and
      a refresh token (automated tests).
- [ ] The flow is refused for: a missing or wrong PKCE verifier, an unregistered
      redirect URI, a reused or expired authorization code, a CIMD document whose
      `client_id` doesn't match its URL, a Google account whose email is not verified,
      and a user who denies consent (automated tests).
- [ ] A CIMD client ID is refused without its metadata being fetched from a private,
      loopback or link-local address (including a public hostname that resolves to
      one), or over plain HTTP; a metadata URL that redirects is refused (automated
      tests).
- [ ] Signing in with an email already in `users` reuses that row; a new email creates
      exactly one new row, named as the requirements say (automated tests).
- [ ] Consent: every authorization shows the page, a repeat for the same client
      included; unticking write yields a token with `shows:read` only (automated
      tests).
- [ ] Refresh: a public client's refresh token rotates, and reusing an old one revokes
      the chain and its access tokens; a confidential client's stays the same; an expired or revoked refresh
      token is refused with `invalid_grant` (automated tests).
- [ ] Through the revocation endpoint, revoking an access token makes it inactive at
      once, and revoking a refresh token makes it and the access tokens issued from it
      unusable (automated tests).
- [ ] Introspection returns `active: true` with the user, client, resource, scopes and
      expiry for a valid token, and `active: false` for an expired, revoked or unknown
      one; a caller without valid credentials is refused (automated tests).
- [ ] `introspectAccessToken` returns the user and scopes for a valid token, and fails
      for an inactive token or one issued for a different resource (automated tests).
- [ ] Unused DCR clients are deleted on the schedule in the requirements (automated
      test).
- [ ] No authorization code, access token or refresh token appears in plain text in
      the database (automated test and inspection).
- [ ] Every table has a `created_at` column that the database fills on insert
      (automated test).
- [ ] Manual check: the full flow, with a real Google sign-in in a browser and a small
      test client, ends with a token that `introspectAccessToken` accepts as the
      signed-in user.
- [ ] `npm run build`, `npm run typecheck`, `npm run lint`, `npm test` and
      `npm run format:check` pass.

## Open questions

None. Left to the plan: deleting expired codes and tokens. Revoked refresh tokens stay until they would have expired, so
reuse of an old one can still be detected.
