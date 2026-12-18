import { integer, timestamp } from "drizzle-orm/pg-core";

/**
 * Every table's key, join tables included: an integer identity, assigned by the
 * database, so the API can address any row the same way. Natural identifiers (a
 * user's email, a genre's name) are unique columns rather than keys: emails change.
 */
export const id = () =>
  integer("id").primaryKey().generatedByDefaultAsIdentity();

/** A point in time; Postgres stores the instant, not the offset it was given in. */
export const instant = (name: string) =>
  timestamp(name, { withTimezone: true, mode: "date" });

/** When the row was inserted, set by the database. */
export const createdAt = () => instant("created_at").notNull().defaultNow();
