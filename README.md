# Live Show Tracker

Each user keeps a personal record of the live shows they've been to and the ones they
plan to see: concerts, stand-up comedy, theatre, anything with a venue and a start time.

Users keep that record managed by talking to an AI agent. The agents
connect to the same data through MCP, so a user can ask Claude, ChatGPT or Gemini to add
a show, remove one, or list what's coming up, and get the current state back,
including interactive views in the chat itself.

## How it fits together

```mermaid
flowchart TD
  hosts["Chat hosts<br/>Claude, ChatGPT, Gemini"]
  google["Google sign-in"]
  auth["services/auth<br/>OAuth server: sign-in, consent, tokens"]
  web["Web app<br/>sign in with Google"]
  api["services/api<br/>MCP tools and in-chat UI for chat hosts,<br/>HTTP endpoints for the web app"]
  sources["Ticketmaster, setlist.fm<br/>show details"]
  authlib["packages/auth<br/>introspection client, scopes"]
  db["packages/db<br/>schema, model types, migrations"]
  pg[("PostgreSQL")]

  hosts -- "connect a user (OAuth)" --> auth
  auth --> google
  hosts --> api
  web --> api
  api -- "check each token" --> authlib
  api -- "look up a show" --> sources
  authlib -- "POST /introspect" --> auth
  auth --> authlib
  api --> db
  auth --> db
  db --> pg

  classDef planned stroke-dasharray: 5 5
  class web,api,sources planned
```

Dashed boxes are planned and haven't been built yet; `services/api` is started:
it checks access tokens but has no operations so far.

Workspaces are split into **packages** (`packages/`, libraries that other workspaces
import) and **services** (`services/`, things that run). Each has a README with its
rules and layout.

- **Database** ([`packages/db`](packages/db/README.md)): the data model for users,
  venues, artists, genres and shows, written with [Drizzle ORM](https://orm.drizzle.team)
  for PostgreSQL. Exports the TypeScript model types and Drizzle client.
- **Auth package** ([`packages/auth`](packages/auth/README.md)): what services share
  about auth. The API service checks each access token with
  `introspectAccessToken()`; scopes, resource URLs and config parsing live here too, so
  the auth service and its callers agree.
- **Auth service** ([`services/auth`](services/auth/README.md)): the OAuth 2.1
  authorization server chat hosts connect through. A user signs in with Google and
  approves the host; the host gets opaque access and refresh tokens.
- **API service** ([`services/api`](services/api/README.md), started): one
  service with two front doors over the same operations. Chat hosts connect to its MCP endpoint (tools, agents and interactive views
  in the chat); the web app calls its HTTP endpoints. Ownership is enforced there, once.
  Show details come from public sources (Ticketmaster, setlist.fm), never from user
  edits.
- **Web app** (planned): see your shows in a browser, signing in with Google; its data
  comes from the API service.

## Roadmap

Intended features, grouped into milestones in rough order. Items get checked off as
they ship.

### 1. Data model

- [x] Tables for users, venues, artists, genres and shows, with foreign keys and join
      tables for many-to-many relations
- [x] Exported TypeScript model types for the other packages
- [x] Tests for the database's constraints (e.g. no duplicate genres)

### 2. API service

- [ ] One service for both the MCP endpoint (chat hosts) and the HTTP endpoints (web
      app), over the same operations: list past and upcoming shows, find a show, add
      it to your record, remove it. No shared operations package: a service can't
      import another service, so the operations live in the one service that serves
      them.
- [ ] Shows come from public sources, not user edits: a user asks for a show and its
      details are looked up on Ticketmaster (upcoming events, concerts, comedy and
      theatre) or setlist.fm (past shows, music only; non-commercial use). Users add
      shows to their record; nobody edits the shared catalog.
- [ ] Ownership enforced in the service: a user can only change their own record
- [ ] Tests that prove one user can't read or change another user's private data

### 3. Sign-in

- [ ] Sign in with Google; a user account is tied to their Google identity
- [ ] Sessions for the web app

### 4. Web app

- [ ] See past and upcoming shows
- [ ] Find a show and add it to your record, or remove it

### 5. Hosting

- [ ] Hosted PostgreSQL for staging and production
- [ ] Migrations applied automatically on deploy
- [ ] Public HTTPS endpoints for the web app and the API service

### 6. MCP endpoint

- [ ] MCP tools over the API service's operations: list your shows, find a show, add
      or remove it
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
- Shows that neither Ticketmaster nor setlist.fm lists (small local gigs, venues that
  sell through other ticketing services)

### Backlog

Repo and tooling work, not tied to a milestone.

Each item has an ID, so code and specs can point at it.

- [x] **BACKLOG-001.** Split the workspaces into `services/` (things that run: the
      auth service now, then the API, MCP server and web app) and `packages/`
      (libraries they import: `db`, and `auth`, the introspection client and shared
      auth vocabulary). Plain npm workspaces, no Turborepo.
- [x] **BACKLOG-002.** `created_at` on the catalog tables (`users`, `venues`,
      `artists`, `genres`, `artist_genres`, `shows`, `acts`, `show_audience`), as the
      `oauth_*` tables already have it: `createdAt()` from `columns.ts`, in a new
      migration, plus a schema-derived test that every table has it.
- [ ] **BACKLOG-003.** Sample data for the local database. It must attach its shows
      to the user whose email is set in `.env`, since signing in with Google only
      shows your own record. Until then, the only fixed data set is the tests' own
      (`packages/db/test/helpers/seed.ts`), which empties every table first.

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

The auth service needs a Google OAuth client and a secret for its own callers: see
[`services/auth/README.md`](services/auth/README.md#running-it). Once `.env` is filled
in, `npm run auth-service:dev` starts it on http://localhost:7469.

With the default local database, stop the auth service before `npm run db:migrate` or
`npm run db:studio`: a PGlite folder can be open in one process at a time.

### Running the API service

`npm run api-service:dev` starts it on http://localhost:7470; it needs `API_URL` and
the `AUTH_*` values in `.env` (see `.env.example`), and the auth service running to
check tokens. It has no operations yet: `/mcp` answers 501 once signed in. See
[`services/api/README.md`](services/api/README.md).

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

The code is the spec: there are no separate spec or plan documents. Comments in the
code explain the decisions that aren't obvious from it, and each workspace's README
holds its rules. To be walked through a change and write it yourself, use the
`/guideme` skill (`.claude/skills/guideme`).
# live-show-tracker
