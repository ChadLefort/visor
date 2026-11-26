# Visor's MCP server

Visor exposes its tools over MCP for Antigravity and external MCP clients at `/api/mcp` (`AGENT_MCP_PATH`), using `@modelcontextprotocol/server` 2.4.0 (exact pins) with `createMcpHandler`. One Streamable HTTP route handles both the 2025 `initialize` handshake and the 2026-07-28 `server/discover` handshake, tested with the SDK client for both (`agent-mcp.test.ts`).

## Who may call

`route.ts` enforces access using existing API rules:

- Loopback requests (`isLoopbackAddress`) pass after the API's foreign-Origin check and the SDK's loopback Host check (blocking DNS rebinding).
- Non-loopback requests require normal API sign-in and Host validation.

## One tool list

`handedOut` and `mcpEntry` (`packages/shared/src/agent-mcp.ts`) derive the tool list from the tool catalog, excluding:

- File, shell, and search tools that external agents already provide
- Workflow-specific tools (stages, checklists, artifacts, runs, and subagents whose reports would wake a chat later)
- Model-only tools (`generate_image`) and hidden tools

New catalog tools expose automatically unless added to those exclusion lists. Descriptions and schemas come from Pi Durable, with hints defaulting to worst-case unless `HINTS` or catalog `readOnly` overrides them.

`tools/list` sorts alphabetically with a 1-minute cache hint. Tool failures, runtime errors, and schema errors return as `isError` results rather than protocol errors.

## Which chat a call runs in

`createMcpChats` (`chats.ts`) resolves every call to an owner chat so browser, device, vault, voice note, `start_chat`, and `planning_context` tools have tabs, files, and records:

- `/api/mcp/chats/<id>` targets that specific chat (used per Antigravity session).
- `/api/mcp` routes to a dedicated visible chat per client titled with the client's handshake name (key `mcp-<name>`, falling back to `User-Agent`). Because 2025 clients send their name only in `initialize`, Visor returns an `Mcp-Session-Id` (`clients.ts`) that subsequent requests repeat.

`callerApi` (`tools.ts`) provides only the chat id and documents; tools requiring live turn context return an error result.

The MCP tasks extension is not built (`@modelcontextprotocol/server` 2.4.0 ships only `ext/skills`), so every tool returns a single synchronous result.
