import { index, integer, pgEnum, pgTable, unique } from "drizzle-orm/pg-core";
import { artists } from "./artists.ts";
import { createdAt, id } from "./columns.ts";
import { shows } from "./shows.ts";

/** An act's place on a show's bill. */
export const actRole = pgEnum("act_role", ["headliner", "opener"]);

/** Join table: a show's bill. An artist appears on a show once, in one role. */
export const acts = pgTable(
  "acts",
  {
    id: id(),
    showId: integer("show_id")
      .notNull()
      .references(() => shows.id, { onDelete: "cascade" }),
    artistId: integer("artist_id")
      .notNull()
      .references(() => artists.id, { onDelete: "restrict" }),
    role: actRole("role").notNull(),
    createdAt: createdAt(),
  },
  (table) => [
    unique().on(table.showId, table.artistId),
    index("acts_artist_id_idx").on(table.artistId),
  ],
);
