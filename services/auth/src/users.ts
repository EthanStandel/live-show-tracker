import { eq } from "drizzle-orm";
import { users, type User, type DatabaseClient } from "@live-show-tracker/db";
import type { SignInIdentity } from "./sign-in-provider.ts";

/**
 * The user a verified sign-in belongs to, matched by email; a new user is
 * created when none matches. The email is lowercased first, so case never splits one
 * person into two users. A new user's `username` is the provider's display name, or the
 * part of the email before `@` when it has none.
 *
 * Two first sign-ins racing on one email both end up with the same row:
 * `on conflict do nothing`, then read whichever row won.
 *
 * Users are matched by email only, not by the provider's permanent account ID
 * (Google's `sub`), so the same email from another provider later is the same user.
 * That is why the email must be verified before this is called.
 */
export async function findOrCreateUser(
  db: DatabaseClient,
  identity: SignInIdentity,
): Promise<User> {
  const email = identity.email.trim().toLowerCase();
  const existing = await findUserByEmail(db, email);
  if (existing !== undefined) return existing;

  const username = identity.name ?? email.slice(0, email.indexOf("@"));
  await db
    .insert(users)
    .values({ email, username })
    .onConflictDoNothing({ target: users.email });
  const created = await findUserByEmail(db, email);
  if (created === undefined) throw new Error("user insert failed");
  return created;
}

async function findUserByEmail(
  db: DatabaseClient,
  email: string,
): Promise<User | undefined> {
  const [user] = await db.select().from(users).where(eq(users.email, email));
  return user;
}
