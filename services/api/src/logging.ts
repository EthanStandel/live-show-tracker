import type { MiddlewareHandler } from "hono";

/**
 * Request log: method, path, status and duration only. Bodies, headers and query
 * strings are never logged: they will carry access tokens and users' data. Hono's own
 * logger prints the full URL, so it isn't used.
 *
 * The same middleware as the auth service's `requestLog`, copied because a service
 * can't import another; if a third service needs it, it moves to a package.
 */
export function requestLog(
  write: (line: string) => void = (line) => console.log(line),
): MiddlewareHandler {
  return async (c, next) => {
    const started = performance.now();
    await next();
    const elapsed = Math.round(performance.now() - started);
    const path = new URL(c.req.url).pathname;
    write(`${c.req.method} ${path} ${c.res.status} ${elapsed}ms`);
  };
}
