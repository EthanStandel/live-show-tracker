import { pgTable, text } from "drizzle-orm/pg-core";
import { id } from "./columns.ts";

export const artists = pgTable("artists", {
  id: id(),
  /** Not unique: different artists can share a name. */
  name: text("name").notNull(),
});
