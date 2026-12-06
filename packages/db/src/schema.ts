import { integer, pgTable, text } from "drizzle-orm/pg-core";

/**
 * Drizzle schema (PostgreSQL): the single source of truth for tables. After
 * changing it, run `npm run db:generate` to write a migration into ./drizzle.
 */
export const users = pgTable("users", {
  id: integer("id").primaryKey().generatedByDefaultAsIdentity(),
  email: text("email").notNull().unique(),
});
