import type { LookupAddress } from "node:dns";
import { MockAgent } from "undici";
import { describe, expect, test } from "vitest";
import {
  DocumentTooLargeError,
  fetchPublicDocument,
  isPublicAddress,
  publicOnlyLookup,
  UnsafeTargetError,
} from "../src/clients/safe-fetch.ts";

describe("address filter", () => {
  test.each([
    "10.0.0.1",
    "172.16.5.4",
    "192.168.1.1",
    "127.0.0.1",
    "169.254.169.254", // cloud metadata
    "100.64.0.1", // carrier-grade NAT
    "0.0.0.0",
    "::1",
    "fe80::1",
    "fc00::1",
    "::ffff:10.0.0.1",
    "::ffff:127.0.0.1",
    "not an address",
  ])("%s isn't public", (address) => {
    expect(isPublicAddress(address)).toBe(false);
  });

  test.each(["8.8.8.8", "2001:4860:4860::8888", "::ffff:8.8.8.8"])(
    "%s is public",
    (address) => {
      expect(isPublicAddress(address)).toBe(true);
    },
  );

  const lookupWith = (addresses: LookupAddress[], all: boolean) =>
    new Promise<{ error: Error | null; result: unknown }>((resolve) => {
      publicOnlyLookup(async () => addresses)(
        "client.example",
        { all },
        (error, address, family) =>
          resolve({ error, result: all ? address : { address, family } }),
      );
    });

  test("a hostname resolving to a private address is refused", async () => {
    const { error } = await lookupWith(
      [{ address: "10.1.2.3", family: 4 }],
      false,
    );
    expect(error).toBeInstanceOf(UnsafeTargetError);
  });

  test("a hostname resolving to a mix of public and private is refused", async () => {
    const { error } = await lookupWith(
      [
        { address: "8.8.8.8", family: 4 },
        { address: "fd00::5", family: 6 },
      ],
      true,
    );
    expect(error).toBeInstanceOf(UnsafeTargetError);
  });

  test("a public hostname resolves as usual", async () => {
    const addresses = [{ address: "8.8.8.8", family: 4 }];
    expect(await lookupWith(addresses, true)).toEqual({
      error: null,
      result: addresses,
    });
    expect(await lookupWith(addresses, false)).toEqual({
      error: null,
      result: { address: "8.8.8.8", family: 4 },
    });
  });
});

describe("fetchPublicDocument", () => {
  test.each([
    "http://client.example/meta.json",
    "https://127.0.0.1/meta.json",
    "https://[::1]/meta.json",
    "https://[::ffff:a00:1]/meta.json",
  ])("refuses %s before connecting", async (url) => {
    await expect(fetchPublicDocument(url)).rejects.toBeInstanceOf(
      UnsafeTargetError,
    );
  });

  test("refuses a hostname that resolves to loopback, on the real connection path", async () => {
    // localhost resolves without the network; the refusal comes from the agent's lookup.
    await expect(
      fetchPublicDocument("https://localhost:8443/meta.json"),
    ).rejects.toBeInstanceOf(UnsafeTargetError);
  });

  const mock = () => {
    const agent = new MockAgent();
    agent.disableNetConnect();
    return { agent, pool: agent.get("https://client.example") };
  };

  test("doesn't follow redirects", async () => {
    const { agent, pool } = mock();
    pool
      .intercept({ path: "/meta.json" })
      .reply(302, "", { headers: { location: "https://10.0.0.1/" } });
    const fetched = await fetchPublicDocument(
      "https://client.example/meta.json",
      { dispatcher: agent },
    );
    expect(fetched.status).toBe(302);
  });

  test("stops reading past the size limit", async () => {
    const { agent, pool } = mock();
    pool.intercept({ path: "/meta.json" }).reply(200, "x".repeat(5 * 1024 + 1));
    await expect(
      fetchPublicDocument("https://client.example/meta.json", {
        dispatcher: agent,
      }),
    ).rejects.toBeInstanceOf(DocumentTooLargeError);
  });

  test("returns the body of a small document", async () => {
    const { agent, pool } = mock();
    pool.intercept({ path: "/meta.json" }).reply(200, '{"a":1}');
    expect(
      await fetchPublicDocument("https://client.example/meta.json", {
        dispatcher: agent,
      }),
    ).toEqual({ status: 200, body: '{"a":1}' });
  });
});
