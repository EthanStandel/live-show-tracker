import { users, type Database } from "@live-show-tracker/db";
import {
  afterAll,
  beforeAll,
  beforeEach,
  describe,
  expect,
  test,
} from "vitest";
import { createAuthApp, type AuthApp } from "../src/app.ts";
import { emptyAuthTables, openTestDatabase } from "./helpers/database.ts";
import { testDeps, type TestDeps } from "./helpers/deps.ts";
import {
  authorizeToRedirect,
  Browser,
  registerClient,
  type RegisteredClient,
} from "./helpers/flow.ts";

let database: Database;
let deps: TestDeps;
let app: AuthApp;
let client: RegisteredClient;

beforeAll(async () => {
  database = await openTestDatabase();
});
beforeEach(async () => {
  await emptyAuthTables(database.client);
  deps = testDeps(database.client);
  app = createAuthApp(deps, { log: false });
  client = await registerClient(app);
});
afterAll(() => database.close());

const signInAs = (identity: TestDeps["signIn"]["identity"]) => {
  deps.signIn.identity = identity;
  return authorizeToRedirect(new Browser(app), { client });
};

describe("matching a Google sign-in to a user", () => {
  test("an email already in users reuses that row", async () => {
    const [existing] = await deps.db
      .insert(users)
      .values({ email: "alice@example.com", username: "Alice From Before" })
      .returning();
    await signInAs({
      email: "Alice@Example.com",
      emailVerified: true,
      name: "Alice Moreno",
    });
    expect(await deps.db.select().from(users)).toEqual([existing]);
  });

  test("a new email creates one user, named by Google", async () => {
    const identity = {
      email: "bob@example.com",
      emailVerified: true,
      name: "Bob Ng",
    };
    await signInAs(identity);
    await signInAs(identity);
    expect(await deps.db.select().from(users)).toEqual([
      expect.objectContaining({ email: "bob@example.com", username: "Bob Ng" }),
    ]);
  });

  test("without a Google name, the username is the email's local part", async () => {
    await signInAs({
      email: "carol.k@example.com",
      emailVerified: true,
      name: undefined,
    });
    expect(await deps.db.select().from(users)).toEqual([
      expect.objectContaining({ username: "carol.k" }),
    ]);
  });
});
