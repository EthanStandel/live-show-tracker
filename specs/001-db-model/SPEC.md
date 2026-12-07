---
id: "001"
name: db-model
---

# 001: DB model

## Goal

Let's start structuring the database model!

The database is going to represent a collection of live shows that a user has seen or intends to see. The database structure will be written out in TypeScript `*.d.ts` type format with any database rules or other notes declared in comments. It will need to be converted to DrizzleORM syntax during implementation. The DrizzleORM models & client should be exported, e.g.

### DrizzleORM model export approximate example

```ts
// schema.ts
export const users = pgTable("users", {
  id: serial("id").primaryKey(),
  username: text("name").notNull(),
});

// models.d.ts, consumed by all clients
import type { InferSelectModel } from "drizzle-orm";
import type { users } from "./schema.ts";

export type User = InferSelectModel<typeof users>;

// client.ts, consumed by APIs & MCPs;
import type { PgDatabase, PgQueryResultHKT } from "drizzle-orm/pg-core";
import type * as schema from "./schema.ts";

export type DatabaseOptions = {
  username?: string;
  password?: string;
};

export type Database = {
  client: PgDatabase<PgQueryResultHKT, typeof schema>;
  close: () => Promise<void>;
  migrate: () => Promise<void>;
};

export function createDatabaseConnection(
  url: string,
  options?: DatabaseOptions,
): Database;
```

### Initial DB Model Types

```ts
// Breaking this out for added context
// This should be a fairly detailed string representing an address that would be understood if plugged into Google Maps
type Address = string;

type User = {
  id: number;
  email: string;
  // Name's are unconstrained. Can be "xXxMetalHeadxXx" or "John Smith"
  // but it's the public facing name for each user if they choose to
  // share their data with other users
  username: string;
  // User provided home address
  home?: Address;
  shows: Array<Show>;
};

type Venue = {
  id: number;
  name: string;
  address: Address;
};

// Unconstrained, but may also include things like
// "stand-up comedy" or "musical" or "theatre"
type Genre = {
  id: number;
  // Enforce unique
  // Enforce lowercase only
  name: string;
};

type Artist = {
  id: number;
  name: string;
  // For a band like Silverstein
  // might include "rock"
  // but maybe also "posthardcore"
  // but maybe also "emo" etc
  genres: Array<Genre>;
};

type Acts = {
  id: number;
  artist: Artist;
  show: Show;
  role: "headliner" | "opener";
};

type Show = {
  id: number;
  venue: Venue;
  // timestamptz type
  doorTime?: Date;
  showTime: Date;
  // includes openers
  audience: Array<User>;
};
```

## Requirements

- The data-model should be properly represented in the database and viewable via `local.drizzle.studio` via the `npm run db:studio` command.
- Every type defined in the [initial db model types](#initial-db-model-types) section should have a corresponding table in the database schema.
  - One-to-many references are foreign keys.
  - Many-to-many references (uses of the `Array<...>` type) should be represented with a separate tables representing that relationship (join table).
  - Multiple instances of the same artist, show, or venue should be shared amongst users.
- The models should be exported from a standalone `*.d.ts` file and be usable in other TypeScript code in future workspaces.
  - Join tables should be represented in exported models.
- The client should be exported to be used by MCPs & APIs.
- Create a small test-suite
  - First test should migrate test a clean step-by-step migration from an empty `memory://` database to the fully featured database. Next, seed the `memory://` database (no tests needed for adding the seed data, a cleaning and reseed can be utilized in a `beforeEach` hook.
  - Test constraint expectations like multiple instances of a genre causing transactions to fail.
  - Other tests can be discussed in planning.

## Out of scope

- Any API, MCP, or UI to interact with the database not provided by current tooling.
- Any data validation. Emails will be authenticated via authorization mechanisms outside the scope of this task. Addresses will be sourced from user input and external sources.
- A TypeScript file outside `packages/db` imports the model types from `@live-show-tracker/db` and type-checks. This will be verified and ensured when adding new packages.
- Seeding sample data outside of what's required for tests.

## Acceptance criteria

- `npm run db:migrate` on an empty database creates every table, with no errors.
- `npm run db:studio` shows every table and relation on local.drizzle.studio.
- `npm run build` and `npm run typecheck` pass.
- `npm run test` passes.
- `npm run lint` passes.
- `npm run format` runs for all changed files before passing the turn.
