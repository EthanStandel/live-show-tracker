# Live Show Tracker

Each user keeps a personal record of the live shows they've been to and the ones they
plan to see: concerts, stand-up comedy, theatre, anything with a venue and a start time.

Users keep that record managed by talking to an AI agent. The agents
connect to the same data through MCP, so a user can ask Claude, ChatGPT or Gemini to add
a show, mark one as attended, or list what's coming up, and get the current state back,
including interactive views in the chat itself.

## How it fits together

```mermaid
flowchart TD
  hosts["Chat hosts<br/>Claude, ChatGPT, Gemini"]
  google["Google sign-in"]
  auth["@live-show-tracker/auth<br/>OAuth server: sign-in, consent, tokens"]
  web["Web app<br/>sign in with Google"]
  mcp["MCP server + agents<br/>tools and in-chat UI"]
  db["@live-show-tracker/db<br/>schema, model types, migrations"]
  pg[("PostgreSQL")]

  hosts -- "connect a user (OAuth)" --> auth
  auth --> google
  hosts --> mcp
  mcp -- "check each token" --> auth
  web --> db
  mcp --> db
  auth --> db
  db --> pg

  classDef planned stroke-dasharray: 5 5
  class web,mcp planned
```

Dashed boxes are planned and haven't been built yet.

- **Database** (`packages/db`): the data model for users, venues, artists, genres and
  shows, written with [Drizzle ORM](https://orm.drizzle.team) for PostgreSQL. Exports the TypeScript model types and Drizzle client.
- **Auth service** (`packages/auth`, [spec 002](specs/002-auth-flow/SPEC.md)): the
  OAuth 2.1 authorization server chat hosts connect through. A user signs in with
  Google and approves the host; the host gets opaque access and refresh tokens, and
  the MCP server checks each access token with `introspectAccessToken()`.
- **Web app** (planned): see and edit your shows in a browser, signing in with Google.
- **MCP server and agents** (planned): let AI agents read and change the data on a user's
  behalf, under the same ownership rules, and render interactive views inside chat hosts
  that support them.

## Roadmap

Intended features, grouped into milestones in rough order. Each milestone becomes one or
more specs in `specs/` when work starts, and items get checked off as they ship.

### 1. Data model _(in progress: [001](specs/001-db-model/SPEC.md))_

- [x] Tables for users, venues, artists, genres and shows, with foreign keys and join
      tables for many-to-many relations
- [ ] Track whether a user attended a show or plans to
- [x] Exported TypeScript model types for the other packages
- [x] Tests for the database's constraints (e.g. no duplicate genres)
- [ ] Sample data for local development

### 2. Data access with ownership rules

- [ ] One shared set of typed operations (add a show, mark attended, list upcoming…)
      used by both the web app and the MCP server
- [ ] Ownership enforced in that layer: a user can only change their own data
- [ ] Tests that prove one user can't read or change another user's private data

### 3. Sign-in

- [ ] Sign in with Google; a user account is tied to their Google identity
- [ ] Sessions for the web app

### 4. Web app

- [ ] See past and upcoming shows
- [ ] Add and edit shows, venues and artists
- [ ] Mark shows as attended or planned

### 5. Hosting

- [ ] Hosted PostgreSQL for staging and production
- [ ] Migrations applied automatically on deploy
- [ ] Public HTTPS endpoints for the web app and the MCP server

### 6. MCP server

- [ ] Tools to read and edit shows, venues, artists and attendance
- [ ] Sign-in through Google so each agent acts as one user, under the same ownership rules
- [ ] Connect it to Claude, ChatGPT and Gemini

### 7. Agentic UI

- [ ] Interactive views inside chat hosts (MCP Apps): a list of shows, editable details
- [ ] Changes made in the chat show up immediately everywhere

### 8. Agents

- [ ] Agents that handle multi-step requests, such as adding several shows from one
      message, or spotting duplicate venues and artists
- [ ] Evaluations that check the agents do the right thing on realistic requests

### Later ideas

- Letting users share their show history with other users under their public username
- Venue time zones, so times always show in the venue's local time

### Backlog

Repo and tooling work, not tied to a milestone.

Each item has an ID, so code and specs can point at it.

- [ ] **BACKLOG-001.** Split the workspaces into `apps/` (things that run: the auth
      service now, then the API, MCP server and web app) and `packages/` (libraries
      they import: `db`). Plain npm workspaces, no Turborepo. `auth` itself splits in
      two: the service moves to `apps/auth`, and the introspection client the API/MCP
      server imports (`introspectAccessToken`, `loadIntrospectionConfig`, the scopes:
      today `packages/auth/src/index.ts`) becomes a library package of its own under
      `packages/`, since an app shouldn't import from another app. `db` and its
      default `pgdata/` stay in `packages/db`.

## Getting started

This is an NPM workspaces monorepo, so installing from the root handles all workspace packages.

```bash
npm install            # also creates the local database in packages/db/pgdata/
npm run build
npm run db:studio      # browse it at https://local.drizzle.studio
npm test
npm run dev            # every app in watch mode, in parallel (the auth service needs .env, below)
```

### Running the auth service

The auth service needs a Google OAuth client and a secret for its own callers:

1. In the [Google Cloud console](https://console.cloud.google.com/apis/credentials),
   create an OAuth client ID of type **Web application**, with
   `http://localhost:7469/callback/google` (your `AUTH_ISSUER_URL` +
   `/callback/google`) as an authorized redirect URI. The consent screen needs the
   `openid`, `email` and `profile` scopes only.
2. Copy `.env.example` to `.env` and fill in `GOOGLE_CLIENT_ID`,
   `GOOGLE_CLIENT_SECRET` and `AUTH_INTROSPECTION_SECRET` (any long random string,
   e.g. `openssl rand -base64 32`).
3. `npm run auth:dev` starts it on http://localhost:7469 (or `npm run dev`, which also
   rebuilds `packages/db` on change). Chat hosts discover it at
   `/.well-known/oauth-authorization-server`.
4. `npm run try-flow -w @live-show-tracker/auth` plays a chat host against it: open
   the URL it prints, sign in with Google, approve, and it prints the user the token
   belongs to.

With the default local database, stop the auth service before `npm run db:migrate` or
`npm run db:studio`: a PGlite folder can be open in one process at a time.

### Choosing a database

`DATABASE_URL` decides which database is used. Set it in the shell, or copy
`.env.example` to `.env` at the repo root and set it there:

| `DATABASE_URL`                              | Database                                                                  |
| ------------------------------------------- | ------------------------------------------------------------------------- |
| `file://./packages/db/pgdata` (the default) | Local PGlite in `packages/db/pgdata/`                                     |
| `file://` + another folder                  | Local PGlite stored in that folder; relative paths start at the repo root |
| `memory://`                                 | In-memory PGlite, for tests                                               |
| `postgres://…`                              | A PostgreSQL server (staging, production)                                 |

For a PostgreSQL server, the username and password should be defined in
`DATABASE_USERNAME` and `DATABASE_PASSWORD`.

## How work happens

Development is spec-driven. Scaffold new specs with `/new-spec {name}`. Specs are otherwise entirely human written. The spec is discussed, turned into an implementation plan (`PLAN.md` in the same folder), and then built from that plan.
