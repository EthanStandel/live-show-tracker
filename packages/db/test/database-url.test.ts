import { describe, expect, test } from "vitest";
import { resolveDatabaseUrl } from "../src/database-url.ts";

const root = "/repo";

describe("resolveDatabaseUrl", () => {
  test("unset or empty → default PGlite folder", () => {
    const expected = { kind: "pglite", dir: "/repo/packages/db/pgdata" };
    expect(resolveDatabaseUrl({}, root)).toEqual(expected);
    expect(resolveDatabaseUrl({ DATABASE_URL: "" }, root)).toEqual(expected);
  });

  test("file:// with a relative folder resolves from the repo root", () => {
    expect(
      resolveDatabaseUrl({ DATABASE_URL: "file://./data/pg" }, root),
    ).toEqual({
      kind: "pglite",
      dir: "/repo/data/pg",
    });
  });

  test("file:// with an absolute folder", () => {
    expect(
      resolveDatabaseUrl({ DATABASE_URL: "file:///var/pg" }, root),
    ).toEqual({
      kind: "pglite",
      dir: "/var/pg",
    });
  });

  test("file:// with no folder is rejected", () => {
    expect(() => resolveDatabaseUrl({ DATABASE_URL: "file://" }, root)).toThrow(
      /no folder/,
    );
  });

  test("memory://", () => {
    expect(resolveDatabaseUrl({ DATABASE_URL: "memory://" }, root)).toEqual({
      kind: "memory",
      url: "memory://",
    });
  });

  test("postgres URL without separate credentials is unchanged", () => {
    const url = "postgres://u:p@db.example.com:5432/shows";
    expect(resolveDatabaseUrl({ DATABASE_URL: url }, root)).toEqual({
      kind: "postgres",
      url,
    });
  });

  test("credentials go after the protocol, percent-encoded", () => {
    const password = "p@ss:w/rd%41 #?";
    const target = resolveDatabaseUrl(
      {
        DATABASE_URL: "postgresql://db.example.com:5432/shows?sslmode=require",
        DATABASE_USERNAME: "show user",
        DATABASE_PASSWORD: password,
      },
      root,
    );
    expect(target.kind).toBe("postgres");
    const url = new URL((target as { url: string }).url);
    expect(url.protocol).toBe("postgresql:");
    expect(decodeURIComponent(url.username)).toBe("show user");
    expect(decodeURIComponent(url.password)).toBe(password);
    expect(url.host).toBe("db.example.com:5432");
    expect(url.pathname).toBe("/shows");
    expect(url.search).toBe("?sslmode=require");
  });

  test("username alone is allowed", () => {
    const target = resolveDatabaseUrl(
      { DATABASE_URL: "postgres://localhost/shows", DATABASE_USERNAME: "me" },
      root,
    );
    expect(target).toEqual({
      kind: "postgres",
      url: "postgres://me@localhost/shows",
    });
  });

  test("password without username is rejected", () => {
    expect(() =>
      resolveDatabaseUrl(
        { DATABASE_URL: "postgres://localhost/shows", DATABASE_PASSWORD: "x" },
        root,
      ),
    ).toThrow(/DATABASE_USERNAME is not/);
  });

  test("credentials in both the URL and the variables are rejected", () => {
    expect(() =>
      resolveDatabaseUrl(
        {
          DATABASE_URL: "postgres://a:b@localhost/shows",
          DATABASE_USERNAME: "c",
        },
        root,
      ),
    ).toThrow(/not both/);
  });

  test("credentials are ignored for PGlite", () => {
    const env = { DATABASE_USERNAME: "u", DATABASE_PASSWORD: "p" };
    expect(
      resolveDatabaseUrl({ ...env, DATABASE_URL: "memory://" }, root).kind,
    ).toBe("memory");
    expect(
      resolveDatabaseUrl({ ...env, DATABASE_URL: "file://./x" }, root).kind,
    ).toBe("pglite");
  });

  test("anything else is rejected without echoing the value", () => {
    for (const DATABASE_URL of [
      "./packages/db/pgdata",
      "mysql://u:secret@host/db",
    ]) {
      expect(() => resolveDatabaseUrl({ DATABASE_URL }, root)).toThrow(
        /must start with/,
      );
      expect(() => resolveDatabaseUrl({ DATABASE_URL }, root)).not.toThrow(
        /secret|pgdata/,
      );
    }
  });
});
