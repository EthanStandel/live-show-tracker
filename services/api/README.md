# API service (`services/api`)

`@live-show-tracker/api-service`: one service with two front doors over the same
operations. Chat hosts (Claude, ChatGPT, Gemini) connect to its MCP endpoint; the web
app calls its HTTP endpoints. Ownership (a user changes only their own record) is
enforced here, once. Access tokens come from the auth service (`services/auth`) and are
checked with `@live-show-tracker/auth` (`packages/auth`).

**No operations yet.** It tells chat hosts where to sign in and checks access tokens;
there is no MCP server and no database access.

## Endpoints

| Route                                           | Access | What                                                                                                 |
| ----------------------------------------------- | ------ | ---------------------------------------------------------------------------------------------------- |
| `GET /.well-known/oauth-protected-resource/mcp` | none   | Where to sign in (RFC 9728), built from `API_URL` and `AUTH_ISSUER_URL`. Also served without `/mcp`. |
| `/mcp`                                          | read   | The MCP endpoint, every method. A placeholder that answers 501 for now.                              |

Anything else answers 404.

## Shape

- `src/server.ts` is the entry point (its npm scripts load the root `.env` with
  `--env-file-if-exists`; it calls `loadApiConfig()` and serves). `createApiApp(deps)`
  in `src/app.ts` builds the app from `ApiDeps` (`src/deps.ts`), which holds only the
  config today. Keep every new outside dependency (database, introspection, clock) in
  `ApiDeps`, so tests can substitute it.
- `app.ts` is the route table. A middleware puts `deps` on every request; handlers are
  `ApiHandler`s that read `c.get("deps")`, never a module-level singleton, so each test
  file builds its own app.
- One file per endpoint (or endpoint group) in `src/routes/`. Each exports its route as
  a `[method, path, ...handlers] as const` tuple (`mcpRoute`), the arguments of Hono's
  `app.on()`.
- `src/auth/` is what a request needs to get past sign-in: `requireScopes()` and the
  URLs it points hosts to.
- Same structure as the auth service on purpose; `src/logging.ts` is a copy of its
  request log, since a service can't import another.

## Adding a route

Add its tuple to one of the three lists `app.ts` passes to `registerRoutes()`, which
puts the list's middleware in front of it:

| List        | Lets through                                     | Handler type           |
| ----------- | ------------------------------------------------ | ---------------------- |
| `noAuth`    | Anyone                                           | `ApiHandler`           |
| `read`      | A token with `shows:read`                        | `AuthenticatedHandler` |
| `readWrite` | A token with both `shows:read` and `shows:write` | `AuthenticatedHandler` |

```ts
registerRoutes(app, {
  noAuth: [protectedResourceMetadataRoute],
  read: [mcpRoute, listShowsRoute],
  readWrite: [addShowRoute, removeShowRoute],
});
```

An `AuthenticatedHandler` reads who is asking from `c.get("caller")` (`userId`,
`scopes`, `clientId`); putting one in `noAuth` is a type error. A refused request gets
401 (no valid token), 403 (missing scope) or 503 (the auth service can't answer).

`/mcp` is in `read` because it serves every tool and a user may allow a host to read
only. **Each write tool must check `shows:write` itself.**

## Rules

- **Identity:** the user is always `c.get("caller").userId`, never a value from the
  request (a path, body or tool argument).
- **Logs:** never log a request body, header or query string; `requestLog` logs
  method, path, status and duration only.
- **Config:** `API_URL` is the service's public URL with no path; the port comes from
  it. The MCP endpoint is `<API_URL>/mcp`, and the auth service's `AUTH_RESOURCES` must
  list exactly that, or tokens are issued for another resource.

## Tests

Vitest in `test/`. Test our own decisions (the rules above), not Hono.

## Running it

`npm run api-service:dev` starts it on http://localhost:7470 (or `npm run dev`, which
starts every service). It needs `API_URL`, `AUTH_ISSUER_URL` and the two
`AUTH_INTROSPECTION_*` variables in the root `.env`; see `.env.example`. Protected
routes answer 503 unless the auth service is running too.

Not yet solved: once this service opens the database, it and the auth service can't
both use the default local PGlite folder (`packages/db/pgdata/`), since PGlite allows
one process per folder.
