# CLAUDE.md

**Live Show Tracker** (`live-show-tracker`): a personal record of live shows (concerts,
comedy, theatre) each user has seen or plans to see. Planned pieces: the database, a web
app where users sign in with Google, and an MCP server plus agents (including agentic UI
in chat hosts such as Claude, ChatGPT and Gemini) that read and modify the data and
return it up to date. Users can only edit their own data.

A non-profit, mostly personal project whose purpose is to show complex, production-grade
agents built from high-level requirements: hold the code to that bar. Names are chosen
for clarity over catchiness.

## Git: the user's, hands off

The user manages git entirely. Never run a git command that changes anything (add,
commit, restore, reset, stash, checkout/switch, rm, mv, branch, merge, rebase, push,
tag): change files with ordinary file operations and leave staging and commits to the
user. The staging area is their review state: **staged = reviewed, unstaged = still to
review**, so touching it mixes the two. Read-only commands (`git status`, `git diff`)
are fine for seeing what changed; when an edit lands on a file that is already staged,
say so, since that file now has unreviewed changes again.

When asked, write commit commands or messages for the user to run; don't run them.

**Current phase: data and auth.** The repo separates **packages** (`packages/`:
libraries other workspaces import, built to `dist/`) from **services** (`services/`:
things that run). Today: `packages/db` (schema, models, client), `packages/auth` (what
services share about auth: token introspection, scopes, config parsing),
`services/auth` (the OAuth authorization server for chat hosts, which imports both)
and `services/api` (the API service: the MCP endpoint and the web app's HTTP
endpoints; it checks access tokens, with `/mcp` a 501 placeholder). A service may import
packages, never another service. The MCP server and UI widgets will be built inside
`services/api`; work one piece at a time and don't scaffold them ahead of the work.

## The code is the spec

There are no separate spec or plan documents. What the code does, and why, lives in
the code itself: comments explain the non-obvious decisions (a standard followed, a
host's quirk, an option rejected), and each workspace's `README.md` holds its rules
and layout. **Read a workspace's README before changing it.** When a change makes a
decision someone couldn't recover from the code alone, record it in a comment where it
applies (or the README, if it spans files), and keep both current. Where a request
leaves a real gap, ask rather than filling it silently. Repo-wide work not tied to
current code goes in the root README's backlog.

Tests cover our own decisions, not what Postgres, Drizzle or Hono already guarantee.

## Commands (from the root)

```bash
npm install            # postinstall: migrates a local PGlite DB only if its folder is missing
npm run build          # tsc, every workspace in order (packages before services)
npm run dev            # every root `<name>:dev` script in parallel (package watch builds + the auth service)
npm run typecheck      # each package's src, test/ and scripts/
npm run lint           # ESLint (eslint.config.ts) over every .ts file in the repo
npm run format         # Prettier over the whole repo (format:check to only report)
npm test               # Vitest, every workspace (npm run test:watch -w <pkg> to watch)
npm run db:generate    # schema changed → write a new migration into drizzle/
npm run db:migrate     # apply pending migrations to the database (drizzle-kit)
npm run db:studio      # browse/edit the database in Drizzle Studio
npm run auth-service:dev    # run the auth service from src (watch mode); needs .env values
npm run auth-service:start  # run the built auth service (dist)
npm run api-service:dev     # run the API service from src (watch mode); needs .env values
npm run api-service:start   # run the built API service (dist)
```

## Conventions

- npm workspaces: a library goes in `packages/<name>` as `@live-show-tracker/<name>`;
  a service goes in `services/<name>` as `@live-show-tracker/<name>-service`, with no
  package exports. New workspaces go in the root `workspaces` array in build order
  (dependencies first). Root scripts are prefixed by the workspace's short name
  (`db:*`, `auth:*`, `auth-service:*`, `api-service:*`). A workspace with a long-running dev process (a watch build or
  a server) gives it a `dev` script and the root a `<name>:dev` script that runs it;
  `npm run dev` starts every root `*:dev` script in parallel with `concurrently`,
  labelled by name, so a new one needs no other wiring.
- Names favour clarity over brevity: say what a function does in full
  (`cleanStaleAuthDataFromDatabase`, not `sweep`). A database helper that looks rows
  up is `find<Type>By<Field>` (`findUserByEmail`, `findOAuthClientByClientId`).
- Formatting is Prettier with its defaults (`.prettierrc` is `{}`), from the root for
  every package. A PostToolUse hook in `.claude/settings.json` formats each file Claude
  writes or edits, so files can change right after an edit: re-read before editing the
  same region again. `.prettierignore` holds what must not be formatted (generated
  files).
- ESM with `NodeNext` resolution. Relative imports name the real file, with its `.ts`
  extension (`./schema.ts`), everywhere: `rewriteRelativeImportExtensions` in
  `tsconfig.base.json` makes `tsc` rewrite them to `.js` in emitted JavaScript, and
  Node's type stripping needs the `.ts` name. Emitted `.d.ts` files keep `.ts`; consumers
  resolve those to the sibling `.d.ts` (checked with a separate NodeNext project).
  Enforced by `npm run lint` (`no-restricted-imports` in `eslint.config.ts`): after
  editing TypeScript, run it along with typecheck and tests.
- **All code is TypeScript**, scripts and tooling included: no `.js`/`.mjs` files.
  Package code compiles with `tsc`. A standalone script (e.g. `packages/db/scripts/`,
  `services/auth/scripts/`) gets a `tsconfig.json` beside it with `noEmit`,
  `erasableSyntaxOnly` and `verbatimModuleSyntax`, and its command type-checks first,
  then runs the `.ts` file with Node's built-in type stripping:
  `tsc -p <dir> && node <dir>/<script>.ts`. Include that `tsc -p` in the package's
  `typecheck` script too. Node >= 22.19 is required (type stripping without a flag; undici 8).
- Tests live in each package's `test/` folder (Vitest `*.test.ts`, plus a tsconfig.json
  that type-checks them), outside `src/` so they never reach `dist/`.
- Environment variables: one root `.env` (gitignored); `.env.example` lists every
  variable with its local value and a comment, so a new variable goes there too. A
  service's config loader requires what it reads (no fallbacks in code), so a missing
  variable fails at startup. Entry points that Node starts load the root `.env` from
  their npm script, with `node --env-file-if-exists=../../.env` (npm runs workspace
  scripts from the package folder); ones Node doesn't start, or that need the repo
  root anyway (`drizzle.config.ts`, `packages/db/scripts/`), use
  `process.loadEnvFile`. Either way shell variables win; library code only reads
  `process.env`, and only through a config loader.
- Local ports: each service takes the next port from 7469 ("SHOW" on a phone keypad):
  7469 auth, 7470 API (one service for both the MCP endpoint and the web app's HTTP
  endpoints), 7471 web app. 7472 is the last before 7473 and 7474, Neo4j's defaults, so
  the service after it starts at 7475. A service's URL in
  `.env.example` uses its port.
- npm 11 reports skipped install scripts (`npm install-scripts ls`): esbuild (via
  drizzle-kit) and fsevents. drizzle-kit works without them; don't approve scripts
  without asking.

Before starting the MCP server or in-chat UI, read `docs/mcp-notes.md` (packages and
APIs researched earlier; re-check versions).

## Answering inline replies

When the user replies to several quoted parts of your last message (blockquotes, often
split by `<!-- reply -->` markers), answer each one as its own section, in this order:

1. The original text they quoted, as a blockquote.
2. Their reply to it, quoted and labelled (`**You:**`).
3. Your answer (`**Me:**`). If the reply asked for an action, describe what you did
   instead of only reporting the result.

Keep their replies in the order they wrote them. Put anything that isn't about one
quote (a closing question, a heads-up) after the last section.
