import { pgTable, text } from "drizzle-orm/pg-core";
import { createdAt, id } from "./columns.ts";

export const users = pgTable("users", {
  id: id(),
  /** The auth service stores it lowercased and finds a signing-in user by it. */
  email: text("email").notNull().unique(),
  /** Public-facing name; deliberately not unique. */
  username: text("username").notNull(),
  /** Home address, as free text that a maps search would understand. */
  home: text("home"),
  createdAt: createdAt(),
});
