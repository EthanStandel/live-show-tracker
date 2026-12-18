import { sql } from "drizzle-orm";
import { check, pgTable, text } from "drizzle-orm/pg-core";
import { createdAt, id } from "./columns.ts";

export const genres = pgTable(
  "genres",
  {
    id: id(),
    /**
     * Lowercase only, e.g. "post-hardcore", "stand-up comedy". Inserting "Rock" fails
     * rather than being lowercased: normalizing input is the API's job, and the
     * check keeps artist genres matching exactly.
     */
    name: text("name").notNull().unique(),
    createdAt: createdAt(),
  },
  (table) => [
    check("genres_name_lowercase", sql`${table.name} = lower(${table.name})`),
  ],
);
