# Visor's MCP server

Visor exposes its tools over MCP for Antigravity and for the agents the owner lets in, at `/api/mcp` (`AGENT_MCP_PATH`), using `@modelcontextprotocol/server` (exact pin in `apps/app/package.json`) with `createMcpHandler`. One Streamable HTTP route handles both the 2025 `initialize` handshake and the 2026-07-28 `server/discover` handshake, tested with the SDK client for both (`agent-mcp.test.ts`). The transport is stateless: there are no session ids.

## Who may call

`route.ts` asks every request for `Authorization: Bearer <token>`, on loopback and beyond it. A sign-in does not open the route, and neither does the caller's address.

- A foreign `Origin` is refused first (`requestPolicy.foreignOrigin`).
- The `Host` must be a loopback name or the configured origin's host, which stops DNS rebinding and still lets a reverse proxy on the same machine forward the public host.
- Anything but a POST to `/api/mcp` answers 405 with `Allow: POST`, token or not, so a 2025 client's GET for a stream is never asked for one. The LAN proxy forwards `Authorization` only on that POST (`KEYED_PATHS`), so a client reaches Visor's shared `.local` address too.
- No token, an unknown token or a revoked one answers 401 with `WWW-Authenticate: Bearer`. Any path below `/api/mcp` then answers 404, so no path names a chat.
- The SDK reads the body itself, so its 4 MiB limit applies.

Tokens are `vmcp_` plus 32 random bytes in base64url (`tokens.ts`). Only the SHA-256 hex of a token is kept or looked up, and no token is logged. There are two kinds:

- **Chat tokens.** `createAntigravity` mints one each time a chat's Antigravity server opens a session and sends it in the ACP `McpServer` `headers` slot. They live in memory and name that chat only. Visor revokes one when the server it was handed to closes (`LiveSessions` `onClosed` names it). That's on Stop, a failed turn, five idle minutes, chat removal, Antigravity sign-in or sign-out, and shutdown. A server that closes late, after its chat's next one started, takes back only its own token.
- **Client tokens.** Made in Settings (`clients-route.ts`, `/api/mcp-clients`) or by `visor mcp` over the control socket (`local-backend/mcp-cli.ts`), and shown once. The Settings route takes the current password as a passkey does, since a token outlives the session. Tokens are kept as rows of `durable_mcp_client` (`client-rows.ts`): id, unique name of at most 60 characters, token hash, tier, the client's chat, created and last-used times. The last-used time is written at most once a minute. Removing the row revokes the token at the next request. A new password removes every row (`endPasswordTrust`): a change, an offline reset, a synced one from a linked instance, and clearing two-factor authentication offline.

The caller a token names reaches the SDK as `authInfo.extra.identity` and from there the per-request server. Nothing a client sends, such as `clientInfo`, `User-Agent` or a path, selects a chat or a name.

## Which tools a token gets

Each catalog entry (`packages/shared/src/tools/tool-catalog.ts`) may carry `mcp: 'read' | 'act' | 'automation'`. A tool with no tier never leaves Visor, so a new tool is unexposed until someone gives it one. A tool that takes an `action` has no tier of its own: its `actions` give each action a tier and `readOnly`, and an action they don't list never leaves Visor. `mcpEntry` (`packages/shared/src/tools/agent-mcp.ts`) turns an entry into its MCP title and hints for a tier, which default to the worst case unless `HINTS` or `readOnly` say otherwise. For an action tool it keeps only the actions the tier reaches, and says the tool only reads when each of those does.

A token gets the tools at or below its tier that are also among its chat's own callable tools (`agent.callable`). Tools turned off in Settings and tools outside the chat's scope stay out. `hand_off`'s `chat` action, the `cron` tool, `run_script` and the `vault` tool are `automation`; its `subagent` action never leaves Visor. An action tool is listed when the tier reaches any of its actions, with its `action` enum cut to those. `tools.ts` refuses a call whose `action` is any other before the gate sees it, since the advertised schema checks nothing. It also refuses a `screen` screenshot with `path` below `act`, since that writes a file (`writesFile`, which the workflow guard reads too). New client tokens default to `act`. A chat token is `automation`, so only its chat's own tool set limits it.

`tools/list` follows the tool catalog's order (`byToolOrder`) with a 1-minute cache hint. Descriptions and schemas come from the chat's registrations and are built once per registration (`tools.ts`), and the action enum is cut for each token.

## How a call runs

`gate.ts` runs every call as a nested `pi.tool` task (`ToolTask`) in the caller's chat, the same task a code mode script's call gets. That one task resolves the tool among the chat's tools, and repairs and validates the arguments with `validateToolArguments`. It runs every `beforeTool` and `afterTool` hook (the workflow guard, run stats, repeated blocks), records intent, applies the tool's replay rule and bounds the output. The SDK is handed a schema that advertises each tool's parameters but validates nothing, so there is one validator and no AJV compile.

- **A chat token's call** goes through `api.executeTool` of the running `antigravity` tool call, which `createAntigravity` tracks per chat (`TurnHost.during`). With no turn running the call is refused.
- **A client token's call** has no model turn to belong to, so `mcpCallTask` (`durable.mcp-call`) stands in as the owner of the nested task. When it settles it appends a `durable.mcp-call` entry with the call and its result, which `snapshot-messages.ts` shows as tool cards and the chat's model never reads.
- Nested calls ignore `executionMode`, so the gate runs a chat's `sequential` tools one at a time itself.
- A call is stopped after 10 minutes (`MCP_CALL_TIMEOUT_MS`), and when the client goes away. The gate aborts the nested task in both cases.
- Results come back as `isError` results with the tool's diagnostics as text, never as protocol errors. A nested result carries the tool's bounded output and no `structuredContent`.

A client's chat (`chats.ts`) has the key `mcp-<client id>` and the client's name as its summary. It is made on the client's first request and again if the owner removed it.

The API leaves an event-stream response's request to the route that sent it, so `route.ts` releases a 2025 client's request once its stream was read or dropped.

The MCP tasks extension is not built (the pinned `@modelcontextprotocol/server` ships only `ext/skills`), so every tool returns a single synchronous result.

## Visor's own MCP servers

`readMcpConfig` (`servers.ts`) leaves out any entry of Pi's `mcp.json` whose URL is this Visor's origin or its loopback port, and logs that it did. That entry is how the Pi CLI reaches Visor, and loading it here would hand a chat tools that run in another chat.

## Other agents

`visor mcp connect <claude|codex|pi>` (`packages/cli-shared/src/features/mcp/connect.ts`) makes a client through the backend's `mcp token create` and writes the agent's entry: `claude mcp add --transport http --scope user ... --header`, a `[mcp_servers.visor]` table with `http_headers` in Codex's `config.toml`, or a `visor` entry with `headers` in Pi's `mcp.json`. If the agent can't be given the token, the client is revoked again.

Sandboxed chats run no commands, and their file tools read at most the memory and projects they review (`files/confinement.ts`). Neither reaches those files or the profile that holds the control socket. An agent in a VM can't reach them either. devvm's allowlist network keeps a VM from this machine's ports unless a rule names one, and the token stays the boundary either way.
