import { MCP_PATH } from "../auth/protected-resource.ts";
import type { AuthenticatedHandler } from "../deps.ts";

/** Placeholder until the MCP server is built: every method answers 501. */
const mcpNotImplemented: AuthenticatedHandler = (c) =>
  c.text("The MCP endpoint is not implemented yet.", 501);

export const mcpRoute = ["ALL", MCP_PATH, mcpNotImplemented] as const;
