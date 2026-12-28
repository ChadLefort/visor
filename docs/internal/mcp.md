# Visor's MCP server

Visor exposes its tools over MCP for Antigravity and for any other agent the owner lets in, at `/api/mcp` (`AGENT_MCP_PATH`), using `@modelcontextprotocol/server` (exact pin in `apps/app/package.json`) with `createMcpHandler`. One Streamable HTTP route handles both the 2025 `initialize` handshake and the 2026-07-28 `server/discover` handshake, tested with the SDK client for both (`agent-mcp.test.ts`). The transport is stateless: there are no session ids.

## Who may call

`route.ts` asks every request for `Authorization: Bearer <token>`, on loopback and beyond it. A sign-in does not open the route, and neither does the caller's address.

- A foreign `Origin` is refused first (`requestPolicy.foreignOrigin`).
- The `Host` must be a loopback name or the configured origin's host, which stops DNS rebinding and still lets a reverse proxy on the same machine forward the public host.
- Anything but a POST to `/api/mcp` answers 405 with `Allow: POST`, token or not, so a 2025 client's GET for a stream is never asked for one. The LAN proxy forwards `Authorization` and the `Mcp-*` headers the 2026 spec requires only on that POST (`KEYED_PATHS`), so a client reaches Visor's shared `.local` address too.
- No token, an unknown token or a revoked one answers 401 with `WWW-Authenticate: Bearer`. Any path below `/api/mcp` then answers 404, so no path names a chat.
- The SDK reads the body itself, so its 4 MiB limit applies.

Tokens are `vmcp_` plus 32 random bytes in base64url (`tokens.ts`). Only the SHA-256 hex of a token is kept or looked up, and no token is logged. There are two kinds:

- **Chat tokens.** `createAntigravity` mints one each time a chat's Antigravity server opens a session and sends it in the ACP `McpServer` `headers` slot. They live in memory and name that chat only. Visor revokes one when the server it was handed to closes (`LiveSessions` `onClosed` names it). That's on Stop, a failed turn, five idle minutes, chat removal, Antigravity sign-in or sign-out, and shutdown. A server that closes late, after its chat's next one started, takes back only its own token.
- **Client tokens.** Made in Settings (`clients-route.ts`, `/api/mcp-clients`) or by `visor mcp` over the control socket (`local-backend/mcp-cli.ts`), and shown once. The Settings route takes the current password as a passkey does, since a token outlives the session. Tokens are kept as rows of `durable_mcp_client` (`client-rows.ts`): id, unique name of at most 60 characters, token hash, tier, the client's chat, created and last-used times. The last-used time is written at most once a minute. Removing the row revokes the token at the next request, and `keepClients` (`agent-mcp.ts`) ends the client's open calls, tasks and streams. A new password removes every row (`endPasswordTrust`): a change, an offline reset, a synced one from a linked instance, and clearing two-factor authentication offline.

The route hands the SDK an `authInfo` that `createAgentMcp` maps back to the caller its token named, for the per-request server. Its `clientId` is `client:<id>` or `chat:<id>`, never the token. Nothing a client sends, such as `clientInfo`, `User-Agent` or a path, selects a chat or a name.

## Which tools a token gets

Each catalog entry (`packages/shared/src/tools/tool-catalog.ts`) may carry `mcp: 'read' | 'act' | 'automation'`. A tool with no tier never leaves Visor, so a new tool is unexposed until someone gives it one. A tool that takes an `action` has no tier of its own: its `actions` give each action a tier and `readOnly`, and an action they don't list never leaves Visor. `mcpEntry` (`packages/shared/src/tools/agent-mcp.ts`) turns an entry into its MCP title and hints for a tier, which default to the worst case unless `HINTS` or `readOnly` say otherwise. For an action tool it keeps only the actions the tier reaches, and says the tool only reads when each of those does.

A token gets the tools at or below its tier that are also among its chat's own callable tools (`agent.callable`). Tools turned off in Settings and tools outside the chat's scope stay out. `hand_off`'s `chat` action, the `cron` tool, `run_script` and the `vault` tool are `automation`; its `subagent` action never leaves Visor. An action tool is listed when the tier reaches any of its actions, with its `action` enum cut to those. `tools.ts` refuses a call whose `action` is any other before the gate sees it, since the advertised schema checks nothing. It also refuses a `screen` screenshot with `path` below `act`, since that writes a file (`writesFile`, which the workflow guard reads too). New client tokens default to `act`. A chat token is `automation`, so only its chat's own tool set limits it.

`tools/list` follows the tool catalog's order (`byToolOrder`) with a 1-minute cache hint. Descriptions and schemas come from the chat's registrations and are built once per registration (`tools.ts`). The action enum is cut for each token, and the description of a tool with fewer actions says which it takes.

`toolsChanged` tells every client with a `subscriptions/listen` stream to read its tools again. The tool registry calls it when it reinstalls Visor's own tools (`reinstall` in `runtime/extensions.ts`), after a link or VM change, or when the tools turned off in Settings change. A 2025 client could only hear of a change on a GET stream, which this server turns down, so its handshake says `listChanged: false`.

## What an outside agent is told

Tool descriptions are written for Visor's own chats, whose system prompt explains the rest. A client gets none of that prompt, so `CLIENT_INSTRUCTIONS` (`agent-mcp.ts`) says who the owner is and what "this conversation" means. A chat token's turn has the prompt and gets the short instructions only.

`skills/` holds guides to work that takes several of Visor's tools, served with the [skills extension](https://modelcontextprotocol.io/extensions/skills/overview) as `skill://<name>/SKILL.md`. `SKILLS` (`skills/skills.ts`) names the tools each one is about, and a client gets a guide when it may act with one of them. A client above the `read` tier has the extension even with no guide to list, so turning off the last tool a guide is about answers with an empty list, not an error. They are listed as plain resources as well, for harnesses that read resources but don't know skills. The owner's own skills never leave Visor.

## How a call runs

`gate.ts` runs every call as a nested `pi.tool` task (`ToolTask`) in the caller's chat, the same task a code mode script's call gets. That one task resolves the tool among the chat's tools, and repairs and validates the arguments with `validateToolArguments`. It runs every `beforeTool` and `afterTool` hook (the workflow guard, run stats, repeated blocks), records intent, applies the tool's replay rule and bounds the output. The SDK is handed a schema that advertises each tool's parameters but validates nothing, so there is one validator and no AJV compile.

- **A chat token's call** goes through `api.executeTool` of the running `antigravity` tool call, which `createAntigravity` tracks per chat (`TurnHost.during`). With no turn running the call is refused.
- **A client token's call** has no model turn to belong to, so `mcpCallTask` (`durable.mcp-call`) stands in as the owner of the nested task. When it settles it appends a `durable.mcp-call` entry with the call and its result, which `snapshot-messages.ts` shows as tool cards and the chat's model never reads.
- Nested calls ignore `executionMode`, so the gate runs a chat's `sequential` tools one at a time itself.
- A call is stopped after 10 minutes (`MCP_CALL_MINUTES` in `packages/shared/src/tools/agent-mcp.ts`), when the client goes away, and when its task is cancelled. The gate aborts the nested task each time.
- One caller may make 300 calls a minute (`CALLS_PER_MINUTE`). The gate refuses the next one with an `isError` result.
- Results come back as `isError` results with the tool's diagnostics as text, never as protocol errors. A nested result carries the tool's bounded output and no `structuredContent`.

A client's chat (`chats.ts`) has the key `mcp-<client id>` and the client's name as its summary. It is made on the client's first request and again if the owner removed it.

The API leaves an event-stream response's request to the route that sent it, so `released.ts` releases a request answered as one once its stream was read or dropped. `client-requests.ts` holds what each client has under way, so that removing the client stops it, and lets go of it then too. `access.ts` joins that to the tokens. A password change deletes the clients in its own transaction, so `api.ts` ends their calls when it hears of one.

## Slow calls

Harnesses give up on a quiet call. Claude Code allows an HTTP server 60 seconds to start responding and five minutes without a response or progress. `long-calls.ts` keeps a slow call alive:

- A tool call's answer is an event stream (`responseMode: 'sse'`), so its headers go out at once. Every other method has a handler of its own with `auto`, since an error the spec gives an HTTP status, such as `-32021`, can't have one once a stream is open. Both share one event bus, so `toolsChanged` reaches every listener.
- A call that came with a progress token hears `notifications/progress` every 15 seconds.
- A client that declares the [tasks extension](https://modelcontextprotocol.io/extensions/tasks/overview), which only the 2026 handshake offers, gets a task once a call has run for 10 seconds. The call goes on without its request, and the client polls `tasks/get` for the result. Faster calls answer directly.

Tasks are kept for an hour in the SDK's `InMemoryTaskStore`. A restart abandons the calls they stand for (`abandonOnRestart`), so keeping them on disk would save nothing. Each is bound to its caller's `clientId`, so another token gets "Task not found". `ext/tasks` and `ext/skills` are marked experimental in the SDK, so read their changes when bumping it.

Visor asks for no input in the middle of a call (elicitation). The hints on each tool let the harness ask its own user first.

## A chat's answer

`hand_off` starts a chat that works on its own, and only a chat on a linked instance reports back. So `chat_answer` (`chats/answer-tool.ts`) takes a chat's key and waits for its latest answer. It reads chats as linked reports do (`createChatTurns` in `chats/linked-runtime.ts`), in a VM too, and never starts a stopped VM for it. Of the chats here it finds only those `search_chats` would. It finds every chat in a VM, which that search doesn't cover. A last turn that failed is an error, so an older answer never passes for a new one. It waits a minute less than a call may take, then says the chat is still working, and the agent calls it again. The key is what lasts, so an answer survives a restart or a client that went away, which a task wouldn't.

It's a personal tool like `search_chats`, so Visor's own general chats can load it as well. A chat on a linked instance still answers with a report in the client's chat in Visor. That report wakes no model there (`isMcpClientChat`), since the client's own agent is the one at work.

## Visor's own MCP servers

`readMcpConfig` (`servers.ts`) leaves out any entry of Pi's `mcp.json` whose URL is this Visor's origin or its loopback port, and logs that it did. That entry is how the Pi CLI reaches Visor, and loading it here would hand a chat tools that run in another chat.

## Other agents

`visor mcp connect <claude|codex|pi>` (`packages/cli-shared/src/features/mcp/connect.ts`) makes a client through the backend's `mcp token create` and writes the agent's entry: `claude mcp add --transport http --scope user ... --header`, a `[mcp_servers.visor]` table with `http_headers` and `tool_timeout_sec` in Codex's `config.toml` (Codex stops a call after 60 seconds otherwise), or a `visor` entry with `headers` and `protocol` in Pi's `mcp.json` (Pi picks the 2025 handshake with a server that speaks both). Without `--tier`, connecting again keeps the tier the client had. If the agent can't be given the token, the client is revoked again.

Sandboxed chats run no commands, and their file tools read at most the memory and projects they review (`files/confinement.ts`). Neither reaches those files or the profile that holds the control socket. An agent in a VM can't reach them either. devvm's allowlist network keeps a VM from this machine's ports unless a rule names one, and the token stays the boundary either way.
