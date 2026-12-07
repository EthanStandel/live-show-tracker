import { pgTable, text } from "drizzle-orm/pg-core";
import { id } from "./columns.ts";

export const users = pgTable("users", {
  id: id(),
  email: text("email").notNull().unique(),
  /** Public-facing name; deliberately not unique. */
  username: text("username").notNull(),
  /** Home address, as free text that a maps search would understand. */
  home: text("home"),
});
