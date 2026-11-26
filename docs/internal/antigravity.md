# Antigravity

When Antigravity is selected for a chat, it runs as the agent rather than as a model driven by Pi. Visor spawns Google's `antigravity-acp` server, uses its Google sign-in flow, and sends only the message that started the turn, with no system prompt, tool list, or earlier messages.

## One turn

1. A message reaches Pi Durable like any chat. `packages/antigravity/src/relay.ts` ignores Pi's system prompt, tools, and history, and returns a call to the `antigravity` tool (registered via `modelTools` in `prepareChat`, like `nothing_to_add`) with the message, model, and a fingerprint of what Antigravity has received.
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

Clients render these directly, so the iPhone app needs no separate mapping. How `agy` titles Visor MCP tool calls is still unverified.

Permission requests and fixed-choice questions wait in `details.pending` and appear on the snapshot as `permission`. The UI renders the prompt in place of the composer and posts the reply to `POST /api/tickets/:key/permission`. Visor never auto-answers, and a restart ends the turn so nothing stays pending.

## Permissions

Every session runs in `yolo`, the most permissive mode `agy` offers (`runUnprompted` in `turn.ts`), with no per-chat toggle. Any prompt `agy` still raises goes to the owner as the snapshot's `permission`.

## One server per chat

Spawning and initializing `agy` takes about 1.5 s, and opening a session takes 1.5 to 4 s. `live.ts` reuses a chat's running server across turns while the folder, sign-in, and fingerprint match.

Visor closes the server on Stop, a failed turn, five idle minutes, chat removal, sign-in, sign-out, or shutdown. A server opened before a close event is discarded rather than kept.

## Visor's tools over MCP

Visor exposes one MCP endpoint, documented in [Visor's MCP server](mcp.md). When the agent advertises `mcpCapabilities.http`, each session gets its chat's URL (`{ type: 'http', name: 'visor', url: '/api/mcp/chats/<id>', headers: [] }`). `agy` 1.5.2 advertises HTTP and SSE, does not connect during `session/new`, and sends `tools/list` on the first turn on a real account.

### In Antigravity's own config

Signing in writes a `visor` entry (`{ serverUrl }`) to `~/.gemini/config/mcp_config.json`, the global config for the `agy` CLI and IDE (the app doesn't print its path, only a Copy Config File Path button). `tools-link.ts` manages this file:

- Edits via `jsonc-parser` to keep other entries, comments, and formatting, and skips writes when the entry already matches.
- Follows symlinks so a stowed config stays a symlink.
- Syncs only on the app's own profile (never in worktrees or tests). Sign-out removes the entry only if it matches this backend's URL.
- Read or write errors don't fail sign-in; the status card shows the error.

## Existing chats and compaction

`configureModel` (`prepare.ts`) configures every model-backed conversation, including subagents. On Antigravity it enables the turn tool and disables Visor's compaction; on any other model it reverses both. `fitAntigravityChats` runs once at startup to update legacy board chats.

A manual `/compact` sends a normal turn to Antigravity (`compact` in `engine.ts`) so it summarizes its own session. `native-tools.ts` blocks all other generations on an Antigravity model, including Visor's own compaction and titles.

## Waiting on the owner

`readPending` (`messages.ts`) puts the pending question in `permission` and marks the ticket `waiting` with the question text. That places the chat in Needs you and routes it through normal push notifications. Replies post to `/permission`, never as chat messages.

## Tests

`packages/antigravity/src/fake-agent.fixture.ts` replaces `agy` so no test contacts Google. It advertises `default`, `auto_edit`, and `yolo`, matching a live probe of `agy` 1.5.2.
