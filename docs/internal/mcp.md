# Visor's MCP server

Visor serves its tools over MCP for Antigravity and every other harness alike. It is one endpoint, `/api/mcp` (`AGENT_MCP_PATH`), built on the official SDK (`@modelcontextprotocol/server` 2.4.0, exact pins) with `createMcpHandler`. One Streamable HTTP route answers both protocol eras, the 2025 `initialize` handshake and the 2026-07-28 `server/discover` one. The tests connect with the SDK's own client in both (`agent-mcp.test.ts`).

## Who may call

`route.ts` holds the whole rule, and it reuses what the API already has. A request from this machine's own address (`isLoopbackAddress`) goes through, after the API's foreign-Origin check and the SDK's loopback Host check, which stop DNS rebinding. Any other address needs the API's own sign-in and passes the API's Host check.

## One tool list

`handedOut` and `mcpEntry` (`packages/shared/src/agent-mcp.ts`) derive the list from the tool catalog: every tool in it except the file, shell and search tools every harness has, a workflow's own (stages, checklists, artifacts, runs and subagents, whose reports would wake a chat later) and the hidden ones. A new catalog tool is offered unless it is added to one of those lists. The rest of what a client is told comes from the Durable tool itself, its description, input schema and output schema. Hints are the worst case unless `HINTS` or the catalog's `readOnly` says otherwise. Tools are listed in name order, with a one minute cache hint on `tools/list`. A failed call, a tool's own error and an input that doesn't match its schema all come back as `isError` results, never as protocol errors.

## Which chat a call runs in

Every call runs as the owner in a chat (`createMcpChats` in `chats.ts`, the one resolver): browser, device, vault, image, voice note, `start_chat` and `planning_context` tools use its tabs, files and records. `/api/mcp/chats/<id>` names the chat, which is how Visor gives each Antigravity session its own. `/api/mcp` has no chat, so it uses one visible chat Visor keeps for each client, titled with the name the client gives in its handshake (`mcp-<name>` as its key; a client that gives none is named for its `User-Agent`). A 2025 client names itself only in `initialize`, so the answer to it carries an `Mcp-Session-Id` (`clients.ts`) that the client repeats, and later calls find its name by it. The call's API (`callerApi` in `tools.ts`) has the chat's id and documents and nothing else of a running call, and a tool that wants more says so as a failed call.

Not built: the tasks extension. The SDK at 2.4.0 has no tasks support (only `ext/skills`), so every tool answers in one result.
