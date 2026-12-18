import { createHash, randomBytes, timingSafeEqual } from "node:crypto";

/*
 * Tokens are opaque random strings, not signed JWTs: they mean nothing on their own and
 * are checked only by asking this server (introspection). Revoking one takes effect at
 * once, and nothing depends on public-key cryptography or signing keys.
 */

/**
 * Prefixes for every secret this server issues. They let secret scanners recognise a
 * leaked value, and let revocation and introspection tell token types apart without
 * looking in several tables.
 */
export const SecretPrefix = {
  accessToken: "lst_at_",
  refreshToken: "lst_rt_",
  authorizationCode: "lst_ac_",
  clientSecret: "lst_cs_",
  authorizationRequest: "lst_ar_",
} as const;

export type SecretKind = keyof typeof SecretPrefix;

/** A new secret: its prefix and 32 random bytes in base64url (256 bits). */
export function newSecret(kind: SecretKind): string {
  return SecretPrefix[kind] + randomBytes(32).toString("base64url");
}

/** Whether `value` looks like a secret of this kind (by prefix only). */
export function isSecretOfKind(value: string, kind: SecretKind): boolean {
  return value.startsWith(SecretPrefix[kind]);
}

/**
 * What the database stores in place of a secret: its SHA-256, in hex. A fast,
 * unsalted hash is enough because every secret carries 256 random bits, so there is
 * nothing to guess; a slow hash (bcrypt, argon2) only matters for low-entropy secrets
 * such as passwords. Lookups stay a unique-index hit on the hash.
 */
export function hashSecret(value: string): string {
  return createHash("sha256").update(value).digest("hex");
}

/**
 * Compare a value a caller supplied with an expected one, in constant time. Both are
 * hashed first, so lengths always match and nothing about the expected value leaks
 * through timing.
 */
export function secretsEqual(supplied: string, expected: string): boolean {
  return timingSafeEqual(digest(supplied), digest(expected));
}

/** Compare a supplied secret with a stored `hashSecret` value, in constant time. */
export function matchesHash(supplied: string, storedHash: string): boolean {
  const expected = Buffer.from(storedHash, "hex");
  const actual = digest(supplied);
  return expected.length === actual.length && timingSafeEqual(actual, expected);
}

/** A public identifier for a dynamically registered client (not a secret). */
export function newClientId(): string {
  return "lst_client_" + randomBytes(16).toString("base64url");
}

function digest(value: string): Buffer {
  return createHash("sha256").update(value).digest();
}
