import { index, integer, pgTable } from "drizzle-orm/pg-core";
import { createdAt, id, instant } from "./columns.ts";
import { venues } from "./venues.ts";

/**
 * A show at a venue, shared by every user who saw or plans to see it. Times are
 * instants; the venue's own time zone isn't recorded yet. Nothing checks that doors
 * open before the show starts: input validation belongs to the API.
 */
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
    createdAt: createdAt(),
  },
  (table) => [
    index("shows_venue_id_idx").on(table.venueId),
    // For "upcoming" and "past" lists.
    index("shows_show_time_idx").on(table.showTime),
  ],
);
