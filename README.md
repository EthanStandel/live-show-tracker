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
  web["Web app<br/>sign in with Google"]
  mcp["MCP server + agents<br/>tools and in-chat UI"]
  db["@live-show-tracker/db<br/>schema, model types, migrations"]
  pg[("PostgreSQL")]

  hosts --> mcp
  web --> db
  mcp --> db
  db --> pg

  classDef planned stroke-dasharray: 5 5
  class web,mcp planned
```

Dashed boxes are planned and haven't been built yet.

- **Database** (`packages/db`): the data model for users, venues, artists, genres and
  shows, written with [Drizzle ORM](https://orm.drizzle.team) for PostgreSQL. Exports the TypeScript model types and Drizzle client.
- **Web app** (planned): Authentication & authorization for the MCP server. Uses sign-in with Google to authenticate but produces and validates a bespoke token.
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

## Getting started

This is an NPM workspaces monorepo, so installing from the root handles all workspace packages.

```bash
npm install            # also creates the local database in packages/db/pgdata/
npm run build
npm run db:studio      # browse it at https://local.drizzle.studio
npm test
```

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
