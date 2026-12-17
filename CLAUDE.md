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

**Current phase: data and auth.** The repo has two workspaces: `packages/db` (schema,
models, client) and `packages/auth` (the OAuth authorization server for chat hosts,
spec 002). The MCP server and UI widgets were removed on purpose and will be rebuilt on
top of them later; work one piece at a time and don't scaffold them again unless asked.

## Development process (spec-driven)

Each task lives in its own folder, `specs/NNN-<name>/` (three-digit ID in order, then a
kebab-case name, e.g. `specs/001-db-model/`). SPEC.md frontmatter carries the same `id`
and `name`. Work happens in this order:

1. **Draft (Claude).** The user describes the task in chat, as loosely or fully as they
   like. Claude creates the folder with `/new-spec`, reads the relevant code, and drafts
   `specs/NNN-<name>/SPEC.md` from that description: goal, requirements, out of scope,
   acceptance criteria, open questions. Write down what the user asked for; where they
   left a gap, don't fill it silently: put it under open questions with a
   recommendation. In chat, say what the draft assumed beyond the user's words.
2. **Refine (together).** Claude raises questions, gaps, risks and anything that looks
   wrong, with a recommendation for each; the user decides, in chat or by editing
   SPEC.md directly. Claude folds each decision into SPEC.md (re-read it first: the user
   may have edited it), so the spec states what's wanted, not the history of the
   discussion. Repeat until the user approves the spec; open questions is empty by then.
   After approval, SPEC.md changes only with the user's agreement.
3. **Plan (Claude).** Once the spec is approved, Claude writes
   `specs/NNN-<name>/PLAN.md`: the decisions on _how_ (each with its reason; decisions
   on _what_ live in SPEC.md), the steps in order as a checklist, the files each step
   touches, and how each acceptance criterion will be verified. Don't write PLAN.md
   before approval, and don't start implementing until the user has seen it.
4. **Build (Claude).** Work from PLAN.md step by step, ticking steps off as they land.
   If reality forces a change, stop and raise it, then record the change and its reason
   in PLAN.md (a "Changes" section) rather than silently diverging. If the change alters
   what's wanted, update SPEC.md to match once the user agrees.
5. **Done.** Every acceptance criterion in SPEC.md has been checked, and PLAN.md says how.

One task at a time: don't start the next spec's work, or build ahead of the current
spec, unless asked.

## Commands (from the root)

```bash
npm install            # postinstall: migrates a local PGlite DB only if its folder is missing
npm run build          # tsc → packages/db/dist
npm run dev            # every root `<name>:dev` script in parallel (db:dev watch build + auth:dev)
npm run typecheck      # each package's src, test/ and scripts/
npm run lint           # ESLint (eslint.config.ts) over every .ts file in the repo
npm run format         # Prettier over the whole repo (format:check to only report)
npm test               # Vitest, every workspace (npm run test:watch -w <pkg> to watch)
npm run db:generate    # schema changed → write a new migration into drizzle/
npm run db:migrate     # apply pending migrations to the database (drizzle-kit)
npm run db:studio      # browse/edit the database in Drizzle Studio
npm run auth:dev       # run the auth service from src (watch mode); needs .env values
npm run auth:start     # run the built auth service (dist)
```

## Conventions

- npm workspaces: new workspaces go in the root `workspaces` array in build order
  (dependencies first). A workspace with a long-running dev process (a watch build or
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
  files, and the `/new-spec` template, whose `{{PLACEHOLDERS}}` Prettier would break).
- ESM with `NodeNext` resolution. Relative imports name the real file, with its `.ts`
  extension (`./schema.ts`), everywhere: `rewriteRelativeImportExtensions` in
  `tsconfig.base.json` makes `tsc` rewrite them to `.js` in emitted JavaScript, and
  Node's type stripping needs the `.ts` name. Emitted `.d.ts` files keep `.ts`; consumers
  resolve those to the sibling `.d.ts` (checked with a separate NodeNext project).
  Enforced by `npm run lint` (`no-restricted-imports` in `eslint.config.ts`): after
  editing TypeScript, run it along with typecheck and tests.
- **All code is TypeScript**, scripts and tooling included: no `.js`/`.mjs` files.
  Package code compiles with `tsc`. A standalone script (e.g. `packages/db/scripts/`,
  `.claude/skills/new-spec/`) gets a `tsconfig.json` beside it with `noEmit`,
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
  7469 auth, 7470 API, 7471 MCP server, 7472 web app. Stop at 7472: 7473 and 7474 are
  Neo4j's defaults, so a fifth service starts at 7475. A service's URL in
  `.env.example` uses its port.
- npm 11 reports skipped install scripts (`npm install-scripts ls`): esbuild (via
  drizzle-kit) and fsevents. drizzle-kit works without them; don't approve scripts
  without asking.

Before starting the MCP server or in-chat UI, read `docs/mcp-notes.md` (packages and
APIs researched earlier; re-check versions).
