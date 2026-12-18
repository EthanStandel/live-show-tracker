const MILLISECOND = 1;
const SECOND = 1000 * MILLISECOND;
const MINUTE = 60 * SECOND;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;

/** How long things last, in milliseconds. Every duration the service uses is here. */
export const Lifetime = {
  /** Short, since hosts refresh freely; revocation is immediate anyway (opaque tokens). */
  accessToken: HOUR,
  /** From the refresh token's last use, so a host in regular use stays connected. */
  refreshToken: 30 * DAY,
  /** OAuth 2.1 recommends at most 10 minutes; hosts exchange codes at once. */
  authorizationCode: 5 * MINUTE,
  /** From `/authorize` to the code: time at Google and on the consent page. */
  authorizationRequest: 10 * MINUTE,
  /** A metadata document client's stored copy is refetched after this. */
  metadataDocument: HOUR,
  /** Codes are kept this long past expiry, so a late reuse is still detected. */
  expiredCodeRetention: DAY,
  /** A DCR client that never received a token is deleted after this. */
  unusedDynamicClient: DAY,
  /** A DCR client with no live refresh token is deleted this long after its last token. */
  idleDynamicClient: 30 * DAY,
} as const;

export function after(start: Date, milliseconds: number): Date {
  return new Date(start.getTime() + milliseconds);
}

export function before(end: Date, milliseconds: number): Date {
  return new Date(end.getTime() - milliseconds);
}

/** Seconds since the epoch, as OAuth responses carry times. */
export function epochSeconds(date: Date): number {
  return Math.floor(date.getTime() / 1000);
}
