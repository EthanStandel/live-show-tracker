import type { MiddlewareHandler } from "hono";

/**
 * Request log: method, path, status and duration only. The query string is left out
 * on purpose (it carries authorization codes and `state`), and bodies and headers are
 * never logged (they carry tokens and secrets). Hono's own logger prints the full URL,
 * so it isn't used.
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
