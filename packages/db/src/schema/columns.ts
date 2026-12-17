import { integer, timestamp } from "drizzle-orm/pg-core";

/** Every table's key: an integer identity, assigned by the database. */
export const id = () =>
  integer("id").primaryKey().generatedByDefaultAsIdentity();

/** A point in time; Postgres stores the instant, not the offset it was given in. */
export const instant = (name: string) =>
  timestamp(name, { withTimezone: true, mode: "date" });

/** When the row was inserted, set by the database. */
export const createdAt = () => instant("created_at").notNull().defaultNow();
