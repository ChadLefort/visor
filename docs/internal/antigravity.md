# Antigravity

When Antigravity is selected for a chat, it runs as the agent rather than as a model driven by Pi. Visor spawns Google's `antigravity-acp` server, uses its Google sign-in flow, and sends only the message that started the turn, with no system prompt, tool list, or earlier messages.

## One turn

1. A message reaches Pi Durable like any chat. `packages/antigravity/src/relay.ts` ignores Pi's system prompt, tools, and history, and returns a call to the `antigravity` tool (registered via `modelTools` in `configureModel`, like `nothing_to_add`) with the message, model, and a fingerprint of what Antigravity has received.
2. `turn-tool.ts` runs the turn. It reuses or starts `agy` (`turn.ts`), resumes or creates a saved session, sets `yolo` mode, sends the message, and streams text, tool calls, and plans into tool output and details (`agent_thought_chunk` is ignored). Stop aborts it, and a restart marks it interrupted.
3. The next generation reads the tool result and emits its text as the reply. Nothing else goes to Google.

Sessions persist per chat in `antigravity-acp-provider/sessions.json` inside the Pi agent folder. `runTurn` (`turn.ts`) resumes a saved session only when both the fingerprint and the chat's folder match. Otherwise it starts a new session and replays sent turns and Antigravity replies from the transcript; a chat with no saved session (such as after switching from another model) starts fresh.

The fingerprint counts turn calls whose result sets `details.sent` (written just before sending the prompt). Turns stopped during startup don't increment it; turns stopped after sending do.

`apps/app/src/server/sandbox/native-tools.ts` rejects any Antigravity request that isn't a recorded conversation turn outside the sandbox, blocking compactions and title generation.

## What the chat shows

`snapshot-messages.ts` replaces the `antigravity` tool call and result with the steps in `details` (`apps/app/src/server/antigravity/messages.ts`). One mapper (`visorCall`) translates them to Visor tool cards:

- `execute` -> `bash`, `read` -> `read`, edit with diff content -> `edit`, `search` -> `grep`, `fetch` -> `web_fetch`, plan -> `checklist`
- Calls to a Visor MCP tool -> that tool
- Everything else -> `mcp__antigravity__<kind>` (plain tool card)

Clients render these directly, so the iPhone app needs no separate mapping. `agy` 1.5.2 titles a call to a Visor MCP tool `visor_<tool>` and nests its arguments under `arguments`, which `visorCall` and `messages.test.ts` rely on.

Permission requests and fixed-choice questions wait in `details.pending` and appear on the snapshot as `permission`. The UI renders the prompt in place of the composer and posts the reply to `POST /api/tickets/:key/permission`. Visor never auto-answers, and a restart ends the turn so nothing stays pending.

## Permissions

Every session runs in `yolo`, the most permissive mode `agy` offers (`runUnprompted` in `turn.ts`), with no per-chat toggle. Any prompt `agy` still raises goes to the owner as the snapshot's `permission`.

The workflow guard is a `beforeTool` hook, so it sees Visor's tools and never `agy`'s own commands and edits. A staged or read-only item on an Antigravity model is not held to its stage. The owner accepts this, and the published models page says so.

A turn that stops answering is ended by the provider package's own watchdog (`prompt-watchdog.ts`): ten minutes with no update, or an hour inside one tool call. Other requests have a two-minute deadline.

## One server per chat

Spawning and initializing `agy` takes about 1.5 s, and opening a session takes 1.5 to 4 s. `live.ts` reuses a chat's running server across turns while the folder, sign-in, and fingerprint match.

Visor closes the server on Stop, a failed turn, five idle minutes, chat removal, sign-in, sign-out, or shutdown. Removal, sign-in, sign-out and shutdown close a server whose turn is still running too, which ends that turn with an error. A server opened before a close event is discarded rather than kept. `createAntigravity` owns the one `LiveSessions`, in tests as in production.

## Visor's tools over MCP

Visor exposes one MCP endpoint, documented in [Visor's MCP server](mcp.md). When the agent advertises `mcpCapabilities.http`, each session it opens is handed `{ type: 'http', name: 'visor', url: '/api/mcp', headers: [{ name: 'Authorization', value: 'Bearer <chat token>' }] }`. `host.mcp` runs once per opened session, so a server kept across turns keeps its token, and the token is revoked when the chat's server closes. `agy` 1.5.2 advertises HTTP and SSE, does not connect during `session/new`, and sends `tools/list` on the first turn on a real account.

A call to one of Visor's tools runs as a nested call of the turn's own `antigravity` tool call (`TurnHost.during` records which call that is), so the workflow guard and the chat's tool set apply to it. That covers Visor's tools only: see [Permissions](#permissions) for what `agy` does itself.

Visor writes nothing to `~/.gemini/config/mcp_config.json`. Earlier versions kept a `visor` entry there with no credential, which the endpoint now refuses. `removeOwnEntry` (`own-config.ts`) takes that entry out at startup, on the app's own profile only, when its URL is this backend's, and leaves the rest of the file as it was.

## Existing chats and compaction

`configureModel` (`models/agent-model.ts`) sets the model of every model-backed conversation, including subagents, and fits the conversation to what `providerTraits` (`models/provider-traits.ts`) says of that model's provider. For a provider with a `turnTool`, which is Antigravity, it offers that tool and turns Visor's compaction off; for any other it takes both back. Both live in the conversation's `AgentDoc` because Pi Durable offers a model only the tools that document names, and its request hooks can change a request's messages but not its tools. The same record says whose own tools run outside the sandbox (`ownTools`) and what signing out takes (`signOut`).

A manual `/compact` sends a normal turn to Antigravity (`compact` in `engine.ts`) so it summarizes its own session. `native-tools.ts` blocks all other generations on an Antigravity model, including Visor's own compaction and titles.

## Waiting on the owner

`readPending` (`messages.ts`) puts the pending question in `permission` and marks the ticket `waiting` with the question text. That places the chat in Needs you and routes it through normal push notifications. Replies post to `/permission`, never as chat messages.

## Tests

`packages/antigravity/src/fake-agent.fixture.ts` replaces `agy` so no test contacts Google. It advertises `default`, `auto_edit`, and `yolo`, matching a live probe of `agy` 1.5.2.
