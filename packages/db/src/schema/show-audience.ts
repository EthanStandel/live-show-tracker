import { index, integer, pgTable, unique } from "drizzle-orm/pg-core";
import { id } from "./columns.ts";
import { shows } from "./shows.ts";
import { users } from "./users.ts";

/**
 * Join table: the users who have seen, or plan to see, a show. One table serves both
 * directions (a user's shows and a show's audience); it is the only per-user data in
 * the catalog. Whether a user attended or only plans to isn't recorded yet.
 */
export const showAudience = pgTable(
  "show_audience",
  {
    id: id(),
    showId: integer("show_id")
      .notNull()
      .references(() => shows.id, { onDelete: "cascade" }),
    userId: integer("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
  },
  (table) => [
    unique().on(table.userId, table.showId),
    index("show_audience_show_id_idx").on(table.showId),
  ],
);
