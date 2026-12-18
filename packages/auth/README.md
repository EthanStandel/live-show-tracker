# `@live-show-tracker/auth`

What every service shares about auth, with no server code in it. The auth service
(`services/auth`) issues tokens; resource servers (the future API/MCP server) check
them with this package. Both sides import the same scopes, resource rules, environment
parsing and introspection response type, so they can't drift apart.

Nothing here may import Hono, the database or anything else only a server needs. Its
one runtime dependency is `zod`.

## Checking an access token

```ts
import {
  introspectAccessToken,
  loadIntrospectionConfig,
} from "@live-show-tracker/auth";

// Once, at startup: reads AUTH_ISSUER_URL, AUTH_INTROSPECTION_CLIENT_ID and
// AUTH_INTROSPECTION_SECRET from process.env, and throws naming any that are missing.
const introspection = loadIntrospectionConfig();

// On every request. `resource` is this service's own URL, as listed in the auth
// service's AUTH_RESOURCES.
const check = await introspectAccessToken(token, resource, introspection);
if (!check.active) {
  // check.reason: "inactive" (unknown, expired, revoked) or "wrong_resource"
  // (issued for another service). Answer 401 either way.
}
// check.userId, check.scopes, check.clientId, check.expiresAt
```

- Every call asks the auth service (`POST /introspect`, RFC 7662), with no cache, so a
  revoked token stops working at once. Tokens are opaque, so there is nothing to
  verify locally.
- `IntrospectionError` means the auth service gave no usable answer (unreachable,
  refused our credentials, answered something unexpected): answer 503, not 401.
- `introspectAccessToken` never reads `process.env`; its config is an argument, and
  tests pass their own `fetch` in the options.

## What else is here

| Export                                                                  | Used for                                                                                                                                |
| ----------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------- |
| `SCOPES`, `Scope` and the scope helpers                                 | `shows:read` and `shows:write`, both limited to the signed-in user's own data. Unknown scopes are dropped; none means both.             |
| `canonicalResource`                                                     | One canonical form for resource URLs (RFC 8707), which the service stores and this package compares against.                            |
| `requiredEnv`, `parseEnv`, `introspectionEnvShape`                      | Config loading: every variable required, no fallbacks, one error naming everything missing. The service's `loadAuthConfig` reuses them. |
| `isLocalHost`                                                           | Where plain `http:` is acceptable (the issuer URL, loopback redirect URIs).                                                             |
| `IntrospectionResponse`, `ActiveIntrospection`, `InactiveIntrospection` | The `/introspect` wire format, as the service sends it.                                                                                 |

## Tests

`npm test -w @live-show-tracker/auth`: unit tests with no network and no database.
How this package behaves against the real service (active, inactive, wrong resource,
refused credentials) is tested in `services/auth/test/introspect-access-token.test.ts`.

Other workspaces import the built `dist/`, so run `npm run build` (or `npm run dev`,
which watches it) after changing `src/`.
