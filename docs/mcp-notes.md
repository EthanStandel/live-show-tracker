# Notes for the MCP phase

Researched while scaffolding, before the server was removed. Re-check versions then.

- MCP SDK v2 split packages: `@modelcontextprotocol/server` (McpServer, stdio at
  `/stdio`) and `@modelcontextprotocol/node` (NodeStreamableHTTPServerTransport). Don't
  use the v1 `@modelcontextprotocol/sdk` alongside them.
- UI in the chat: `@modelcontextprotocol/ext-apps` (MCP Apps). Server registers a
  `ui://…` resource (mime `text/html;profile=mcp-app`) via `registerAppResource` and links
  a tool to it with `_meta.ui.resourceUri` via `registerAppTool`; the widget is one
  self-contained HTML file (Vite + vite-plugin-singlefile) using `App` from the package
  root (`ontoolresult`, `callServerTool`).
- Remote hosts need a public HTTPS `/mcp` endpoint, and auth before real data goes in.
