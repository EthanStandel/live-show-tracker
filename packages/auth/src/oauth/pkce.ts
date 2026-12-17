import { createHash } from "node:crypto";
import { secretsEqual } from "./secrets.ts";

/** RFC 7636: 43–128 characters from the unreserved set. */
const VERIFIER = /^[A-Za-z0-9\-._~]{43,128}$/;

/** RFC 7636: a S256 challenge is 43 base64url characters (a SHA-256 digest). */
const CHALLENGE = /^[A-Za-z0-9\-_]{43}$/;

export function isCodeChallenge(value: string): boolean {
  return CHALLENGE.test(value);
}

/** Whether `verifier` is the one whose S256 challenge is `challenge`. */
export function verifyPkce(verifier: string, challenge: string): boolean {
  if (!VERIFIER.test(verifier)) return false;
  const computed = createHash("sha256").update(verifier).digest("base64url");
  return secretsEqual(computed, challenge);
}
