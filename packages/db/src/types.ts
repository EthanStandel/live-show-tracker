import type { users } from "./schema.ts";

/** A row of `users` as read from the database. */
export type User = typeof users.$inferSelect;

/** Values accepted when inserting into `users` (`id` is optional: it is assigned). */
export type NewUser = typeof users.$inferInsert;
