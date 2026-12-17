/**
 * `@live-show-tracker/auth`, as other packages use it: checking access tokens. The
 * auth service itself starts from `server.ts`; nothing here imports the server, Hono
 * or the database. BACKLOG-001: this becomes a library package of its own.
 */
export {
  introspectAccessToken,
  IntrospectionError,
  type AccessTokenCheck,
  type IntrospectOptions,
} from "./introspect-access-token.ts";
export {
  loadIntrospectionConfig,
  type IntrospectionConfig,
} from "./introspection-config.ts";
export { SCOPES, type Scope } from "./oauth/scopes.ts";
