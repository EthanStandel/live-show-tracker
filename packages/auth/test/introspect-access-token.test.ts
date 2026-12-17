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
import {
  introspectAccessToken,
  IntrospectionError,
  type IntrospectionConfig,
  type IntrospectOptions,
} from "../src/index.ts";
import { Lifetime } from "../src/lifetimes.ts";
import { emptyAuthTables, openTestDatabase } from "./helpers/database.ts";
import {
  ISSUER,
  OTHER_RESOURCE,
  RESOURCE,
  testDeps,
  type TestDeps,
} from "./helpers/deps.ts";
import { connect, registerClient } from "./helpers/flow.ts";

let database: Database;
let deps: TestDeps;
let app: AuthApp;
let config: IntrospectionConfig;
let options: IntrospectOptions;

beforeAll(async () => {
  database = await openTestDatabase();
});
beforeEach(async () => {
  await emptyAuthTables(database.client);
  deps = testDeps(database.client);
  app = createAuthApp(deps, { log: false });
  config = {
    issuer: ISSUER,
    clientId: "api",
    secret: "api-introspection-secret",
  };
  options = {
    // The API's requests go straight to the app instead of over the network.
    fetch: async (input, init) => app.request(input, init),
  };
});
afterAll(() => database.close());

describe("introspectAccessToken", () => {
  test("an active token for this resource gives its user and scopes", async () => {
    const client = await registerClient(app);
    const { accessToken } = await connect(app, client, { write: false });
    const [user] = await deps.db.select().from(users);
    expect(
      await introspectAccessToken(accessToken, RESOURCE, config, options),
    ).toEqual({
      active: true,
      userId: user!.id,
      clientId: client.clientId,
      scopes: ["shows:read"],
      expiresAt: new Date(deps.now().getTime() + Lifetime.accessToken),
    });
  });

  test("a token issued for another resource is wrong_resource", async () => {
    const { accessToken } = await connect(app, await registerClient(app));
    expect(
      await introspectAccessToken(accessToken, OTHER_RESOURCE, config, options),
    ).toEqual({ active: false, reason: "wrong_resource" });
  });

  test("an inactive token is inactive", async () => {
    const { accessToken } = await connect(app, await registerClient(app));
    deps.clock.advance(Lifetime.accessToken);
    expect(
      await introspectAccessToken(accessToken, RESOURCE, config, options),
    ).toEqual({ active: false, reason: "inactive" });
  });

  test("refused credentials throw instead of looking like an inactive token", async () => {
    await expect(
      introspectAccessToken(
        "lst_at_x",
        RESOURCE,
        { ...config, secret: "wrong" },
        options,
      ),
    ).rejects.toBeInstanceOf(IntrospectionError);
  });

  test("an unreachable auth service throws", async () => {
    await expect(
      introspectAccessToken("lst_at_x", RESOURCE, config, {
        fetch: async () => {
          throw new TypeError("fetch failed");
        },
      }),
    ).rejects.toBeInstanceOf(IntrospectionError);
  });
});
