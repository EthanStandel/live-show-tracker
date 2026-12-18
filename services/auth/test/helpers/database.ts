import { getTableName, sql } from "drizzle-orm";
import {
  createDatabaseConnection,
  oauthAccessTokens,
  oauthAuthorizationCodes,
  oauthAuthorizationRequests,
  oauthClients,
  oauthGrants,
  oauthRefreshTokens,
  users,
  type Database,
  type DatabaseClient,
} from "@live-show-tracker/db";

/** Every table the auth service writes, plus `users`, which it reads and creates. */
export const authTables = [
  users,
  oauthClients,
  oauthAuthorizationRequests,
  oauthGrants,
  oauthAuthorizationCodes,
  oauthAccessTokens,
  oauthRefreshTokens,
];

/** A fresh in-memory database with every migration applied. Close it in `afterAll`. */
export async function openTestDatabase(): Promise<Database> {
  const database = createDatabaseConnection("memory://");
  await database.migrate();
  return database;
}

/** Delete every row the auth tests can create, and restart the id sequences. */
export async function emptyAuthTables(db: DatabaseClient): Promise<void> {
  const names = sql.join(
    authTables.map((table) => sql.identifier(getTableName(table))),
    sql`, `,
  );
  await db.execute(sql`truncate ${names} restart identity cascade`);
}
