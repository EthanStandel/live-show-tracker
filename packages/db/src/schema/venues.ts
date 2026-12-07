import { pgTable, text } from "drizzle-orm/pg-core";
import { id } from "./columns.ts";

export const venues = pgTable("venues", {
  id: id(),
  name: text("name").notNull(),
  /** Free text that a maps search would understand. */
  address: text("address").notNull(),
});
