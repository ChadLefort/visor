# Visor's MCP server

Visor serves its tools over MCP for Antigravity and every other harness alike. It is one endpoint, `/api/mcp` (`AGENT_MCP_PATH`), built on the official SDK (`@modelcontextprotocol/server` 2.4.0, exact pins) with `createMcpHandler`. One Streamable HTTP route answers both protocol eras, the 2025 `initialize` handshake and the 2026-07-28 `server/discover` one. The tests connect with the SDK's own client in both (`agent-mcp.test.ts`).

## Who may call

`route.ts` is the whole rule, built from what the API already has: a request from this machine's own address (`isLoopbackAddress`) goes through, with the API's foreign-Origin check and the SDK's loopback Host check against DNS rebinding; any other address needs the API's own sign-in, and the API's Host check. There are no tokens and no settings.

## One tool list

`handedOut` and `mcpEntry` (`packages/shared/src/agent-mcp.ts`) derive the list from the tool catalog: every tool in it except the file, shell and search tools every harness has, a workflow's own (stages, checklists, artifacts, runs and subagents, whose reports would wake a chat later), the hidden ones, and the ones that need a chat around them. Those are browser, device, vault, image, speech, `start_chat` and `planning_context`: a call has no chat, so a tool that wants one is left out for everyone (`IN_A_CHAT`). A new catalog tool is offered unless it is added to one of those lists. The rest of what a client is told comes from the Durable tool itself, its description, input schema and output schema. Hints are the worst case unless `HINTS` or the catalog's `readOnly` says otherwise. Tools are listed in name order, with a one minute cache hint on `tools/list`. A failed call, a tool's own error and an input that doesn't match its schema all come back as `isError` results, never as protocol errors.

Every call runs as the owner with no chat (`callerApi` in `tools.ts`): a call says it's in a chat that has no project, which is all the owner's tools ask, and any other part of a chat's API says it needs one.

Not built: the tasks extension. The SDK at 2.4.0 has no tasks support (only `ext/skills`), so every tool answers in one result.
