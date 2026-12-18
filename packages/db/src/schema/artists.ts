import { pgTable, text } from "drizzle-orm/pg-core";
import { createdAt, id } from "./columns.ts";

export const artists = pgTable("artists", {
  id: id(),
  /** Not unique: different artists can share a name. */
  name: text("name").notNull(),
  createdAt: createdAt(),
});
