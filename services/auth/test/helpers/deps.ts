import type { FetchedDocument } from "../../src/clients/safe-fetch.ts";
import type { AuthConfig } from "../../src/config.ts";
import type { AuthDeps } from "../../src/deps.ts";
import type { DatabaseClient } from "@live-show-tracker/db";
import { FakeSignInProvider } from "./fake-sign-in-provider.ts";

export const ISSUER = "https://auth.test";
export const RESOURCE = "https://api.test/mcp";
export const OTHER_RESOURCE = "https://other.test/mcp";

export const testConfig: AuthConfig = {
  issuer: ISSUER,
  port: 7469,
  resources: [RESOURCE, OTHER_RESOURCE],
  google: { clientId: "google-client", clientSecret: "google-secret" },
  introspection: { clientId: "api", secret: "api-introspection-secret" },
};

/** A clock that only moves when told to. */
export class TestClock {
  current = new Date("2026-12-01T12:00:00Z");

  now = (): Date => new Date(this.current);

  advance(milliseconds: number): void {
    this.current = new Date(this.current.getTime() + milliseconds);
  }
}

/** Metadata documents served by URL, counting each fetch. */
export class FakeDocuments {
  readonly documents = new Map<string, FetchedDocument>();
  fetches = 0;

  serve(url: string, document: unknown, status = 200): void {
    this.documents.set(url, { status, body: JSON.stringify(document) });
  }

  fetch = async (url: string): Promise<FetchedDocument> => {
    this.fetches += 1;
    const document = this.documents.get(url);
    if (document === undefined) throw new Error(`no document at ${url}`);
    return document;
  };
}

export type TestDeps = AuthDeps & {
  clock: TestClock;
  signIn: FakeSignInProvider;
  documents: FakeDocuments;
};

export function testDeps(db: DatabaseClient): TestDeps {
  const clock = new TestClock();
  const documents = new FakeDocuments();
  return {
    db,
    config: testConfig,
    signIn: new FakeSignInProvider(),
    now: clock.now,
    fetchMetadataDocument: documents.fetch,
    clock,
    documents,
  };
}
