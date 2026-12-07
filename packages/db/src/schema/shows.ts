import { index, integer, pgTable } from "drizzle-orm/pg-core";
import { id, instant } from "./columns.ts";
import { venues } from "./venues.ts";

export const shows = pgTable(
  "shows",
  {
    id: id(),
    venueId: integer("venue_id")
      .notNull()
      .references(() => venues.id, { onDelete: "restrict" }),
    /** When doors open, if known. */
    doorTime: instant("door_time"),
    showTime: instant("show_time").notNull(),
  },
  (table) => [
    index("shows_venue_id_idx").on(table.venueId),
    index("shows_show_time_idx").on(table.showTime),
  ],
);
