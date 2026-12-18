import { sortScopes, type Scope } from "@live-show-tracker/auth";
import type { AuthHandler } from "../deps.ts";
import { findPendingRequestByHandle } from "../grants/authorization-requests.ts";
import { errorPage } from "../pages/error.ts";
import { redirectWithCode, redirectWithError } from "./complete.ts";

/**
 * `POST /consent`: the user's answer on the consent page. The form's handle must
 * match this browser's cookie, and the request must already have a signed-in user.
 * Read access is granted as requested; write only if its box stayed ticked. Nothing
 * is remembered: the next authorization asks again.
 */
export const consent: AuthHandler = async (c) => {
  const deps = c.get("deps");
  const form = await c.req.parseBody();
  const handle = typeof form.handle === "string" ? form.handle : undefined;
  const pending = await findPendingRequestByHandle(deps, c, handle);
  const userId = pending?.request.userId;
  if (pending === undefined || userId == null) {
    return errorPage(
      c,
      "This sign-in has expired or was started in another browser.",
    );
  }

  const requested = sortScopes(pending.request.scopes);
  const granted: Scope[] = requested.filter(
    (scope) => scope !== "shows:write" || form.write === "on",
  );
  if (form.decision !== "approve" || granted.length === 0) {
    return redirectWithError(
      deps,
      c,
      pending,
      "access_denied",
      "The user denied access.",
      303,
    );
  }

  return redirectWithCode(deps, c, pending, userId, granted, 303);
};
