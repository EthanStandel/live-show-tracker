import { index, integer, pgTable, unique } from "drizzle-orm/pg-core";
import { artists } from "./artists.ts";
import { createdAt, id } from "./columns.ts";
import { genres } from "./genres.ts";

/** Join table: an artist's genres. */
export const artistGenres = pgTable(
  "artist_genres",
  {
    id: id(),
    artistId: integer("artist_id")
      .notNull()
      .references(() => artists.id, { onDelete: "cascade" }),
    genreId: integer("genre_id")
      .notNull()
      .references(() => genres.id, { onDelete: "restrict" }),
    createdAt: createdAt(),
  },
  (table) => [
    unique().on(table.artistId, table.genreId),
    index("artist_genres_genre_id_idx").on(table.genreId),
  ],
);
