import type { Database } from "@live-show-tracker/db";
import { afterAll, beforeAll, expect, test } from "vitest";
import { createAuthApp, type AuthApp } from "../src/app.ts";
import { authTables, openTestDatabase } from "./helpers/database.ts";
import { testDeps } from "./helpers/deps.ts";
import {
  authorizeToCode,
  Browser,
  exchange,
  pkcePair,
  registerClient,
  tokenRequest,
} from "./helpers/flow.ts";

let database: Database;
let app: AuthApp;

beforeAll(async () => {
  database = await openTestDatabase();
  app = createAuthApp(testDeps(database.client), { log: false });
});
afterAll(() => database.close());

test("no code, token or client secret is stored in plain text", async () => {
  const client = await registerClient(app, "client_secret_post");
  const { verifier, challenge } = pkcePair();
  const browser = new Browser(app);
  // Start a second authorization and leave it pending, so its handle is stored too.
  await browser.get(
    `/authorize?${new URLSearchParams({
      response_type: "code",
      client_id: client.clientId,
      redirect_uri: client.redirectUri,
      code_challenge: challenge,
      code_challenge_method: "S256",
    })}`,
  );
  const pendingHandle = browser.cookies.get("lst_auth_request")!;
  const code = await authorizeToCode(new Browser(app), { client, challenge });
  const first = await exchange(app, client, code, verifier);
  const refreshed = (await (
    await tokenRequest(app, client, {
      grant_type: "refresh_token",
      refresh_token: first.body.refresh_token as string,
    })
  ).json()) as { access_token: string };

  const secrets = [
    client.secret!,
    pendingHandle,
    code,
    first.body.access_token as string,
    first.body.refresh_token as string,
    refreshed.access_token,
  ];
  for (const secret of secrets)
    expect(secret).toMatch(/^lst_(cs|ar|ac|at|rt)_/);

  // Every row of every auth table, as text.
  const everything = JSON.stringify(
    await Promise.all(
      authTables.map((table) => database.client.select().from(table)),
    ),
  );
  for (const secret of secrets) {
    expect(everything).not.toContain(secret);
    // Nor any long fragment of it.
    expect(everything).not.toContain(secret.slice(7, 30));
  }
});
