/**
 * `@live-show-tracker/auth`: what services share about auth, with no server code.
 *
 * - Resource servers (the future API/MCP server) check access tokens with
 *   `introspectAccessToken`, configured once by `loadIntrospectionConfig`.
 * - The auth service (`services/auth`) uses the same scopes, resource rules,
 *   environment parsing and introspection response type, so both sides agree.
 *
 * Nothing here may import Hono, the database or anything else only a server needs.
 */
export {
  introspectAccessToken,
  IntrospectionError,
  type AccessTokenCheck,
  type IntrospectOptions,
} from "./introspect-access-token.ts";
export {
  introspectionEnvShape,
  loadIntrospectionConfig,
  parseEnv,
  requiredEnv,
  type IntrospectionConfig,
} from "./introspection-config.ts";
export type {
  ActiveIntrospection,
  InactiveIntrospection,
  IntrospectionResponse,
} from "./introspection-response.ts";
export { isLocalHost } from "./local-host.ts";
export { canonicalResource } from "./resources.ts";
export {
  SCOPES,
  coversScopes,
  formatScopes,
  isScope,
  requestedScopes,
  sortScopes,
  type Scope,
} from "./scopes.ts";
