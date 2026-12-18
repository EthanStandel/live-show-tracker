import { lookup as dnsLookup, type LookupAddress } from "node:dns";
import { isIP } from "node:net";
import ipaddr from "ipaddr.js";
import { Agent, fetch, type Dispatcher } from "undici";

/**
 * Fetching URLs that clients supply (Client ID Metadata Documents) without letting a
 * client aim this server at its own network (server-side request forgery).
 *
 * Only `https:` URLs are fetched, redirects are never followed, and every address is
 * checked against an allowlist: ipaddr.js must classify it as `unicast` (public), after
 * unwrapping IPv4-mapped IPv6. Every special-use range (private, loopback, link-local,
 * unique-local, carrier-grade NAT, 6to4, Teredo, documentation…) is refused without
 * being listed here. The check runs inside the connection's own DNS lookup, so it
 * applies to the address actually connected to and a second, different DNS answer
 * (DNS rebinding) can't slip past it.
 */

export class UnsafeTargetError extends Error {
  override name = "UnsafeTargetError";
}

/** Whether an IP address is on the public internet. */
export function isPublicAddress(address: string): boolean {
  if (!ipaddr.isValid(address)) return false;
  return ipaddr.process(address).range() === "unicast";
}

/** Resolve a hostname to every address it has (the shape `dns.lookup` returns with `all`). */
export type Resolver = (hostname: string) => Promise<LookupAddress[]>;

const systemResolver: Resolver = (hostname) =>
  new Promise((resolve, reject) => {
    dnsLookup(hostname, { all: true }, (error, addresses) =>
      error ? reject(error) : resolve(addresses),
    );
  });

type LookupCallback = (
  error: NodeJS.ErrnoException | null,
  address: string | LookupAddress[],
  family?: number,
) => void;

/**
 * A `lookup` for `net`/`tls.connect` that refuses a hostname if any of its addresses
 * isn't public. Refusing a mix (rather than picking a public one) keeps a hostname that
 * also points inward from being used at all.
 */
export function publicOnlyLookup(resolve: Resolver = systemResolver) {
  return (
    hostname: string,
    options: { all?: boolean },
    callback: LookupCallback,
  ): void => {
    resolve(hostname).then(
      (addresses) => {
        const refused = addresses.find(
          (entry) => !isPublicAddress(entry.address),
        );
        const [first] = addresses;
        if (refused !== undefined || first === undefined) {
          callback(
            new UnsafeTargetError(
              `${hostname} resolves to an address that isn't public`,
            ),
            [],
          );
        } else if (options.all) {
          callback(null, addresses);
        } else {
          callback(null, first.address, first.family);
        }
      },
      (error: NodeJS.ErrnoException) => callback(error, []),
    );
  };
}

/** An undici dispatcher whose connections can only reach public addresses. */
export function publicOnlyAgent(resolve?: Resolver): Dispatcher {
  return new Agent({ connect: { lookup: publicOnlyLookup(resolve) } });
}

export type FetchedDocument = { status: number; body: string };

export class DocumentTooLargeError extends Error {
  override name = "DocumentTooLargeError";
}

export type SafeFetchOptions = {
  /** Defaults to `publicOnlyAgent()`. Tests pass undici's `MockAgent`. */
  dispatcher?: Dispatcher;
  /** Default 5 seconds: well inside Claude's 10-second limit on the whole request. */
  timeoutMs?: number;
  /** Default 5 KB; a real metadata document is a few hundred bytes. */
  maxBytes?: number;
};

/**
 * GET a JSON document from a client-supplied URL, under the rules above, reading at
 * most `maxBytes`. Resolves with the status and body for any response (a redirect
 * comes back as its 3xx status, unfollowed); rejects with `UnsafeTargetError` for a
 * URL or address it won't fetch, `DocumentTooLargeError`, or a network error.
 */
export async function fetchPublicDocument(
  url: string,
  options: SafeFetchOptions = {},
): Promise<FetchedDocument> {
  const target = new URL(url);
  if (target.protocol !== "https:") {
    throw new UnsafeTargetError("only https URLs are fetched");
  }
  // An IP literal never goes through DNS lookup, so check it here.
  const literal = target.hostname.replace(/^\[(.*)\]$/, "$1");
  if (isIP(literal) !== 0 && !isPublicAddress(literal)) {
    throw new UnsafeTargetError(`${literal} isn't a public address`);
  }

  try {
    const response = await fetch(target, {
      redirect: "manual",
      headers: { Accept: "application/json" },
      signal: AbortSignal.timeout(options.timeoutMs ?? 5_000),
      dispatcher: options.dispatcher ?? defaultAgent(),
    });
    const body = await readCapped(response.body, options.maxBytes ?? 5 * 1024);
    return { status: response.status, body };
  } catch (error) {
    // fetch wraps connection errors ("fetch failed"); surface our own refusal.
    throw findCause(error, UnsafeTargetError) ?? error;
  }
}

function findCause<T extends Error>(
  error: unknown,
  type: new (...args: never[]) => T,
): T | undefined {
  for (let current = error; current instanceof Error; current = current.cause) {
    if (current instanceof type) return current;
    if (current instanceof AggregateError) {
      for (const inner of current.errors) {
        const found = findCause(inner, type);
        if (found) return found;
      }
    }
  }
  return undefined;
}

let sharedAgent: Dispatcher | undefined;
function defaultAgent(): Dispatcher {
  sharedAgent ??= publicOnlyAgent();
  return sharedAgent;
}

async function readCapped(
  stream: ReadableStream<Uint8Array> | null,
  maxBytes: number,
): Promise<string> {
  if (stream === null) return "";
  const reader = stream.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.byteLength;
    if (total > maxBytes) {
      await reader.cancel();
      throw new DocumentTooLargeError(`document is over ${maxBytes} bytes`);
    }
    chunks.push(value);
  }
  return Buffer.concat(chunks).toString("utf8");
}
