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

Permission requests and fixed-choice questions wait in `details.pending` and appear on the snapshot as `permission`. The UI renders the prompt in place of the composer and posts the reply to `POST /api/tickets/:key/permission`. Visor answers them itself only in a limited chat (see [Permissions](#permissions)), and a restart ends the turn so nothing stays pending.

## Permissions

A chat whose callable tools include a file-changing tool (`edit` or `write`) and the shell runs in `yolo`, the most permissive mode `agy` offers, and any prompt `agy` still raises goes to the owner as the snapshot's `permission`.

A chat that withholds either is **limited** (`turnLimits` in `apps/app/src/server/antigravity/limits.ts`): a review council's members, and any subagent whose agent definition lists its tools without them (`tools: read, bash`). So is a chat in a read-only stage or a memory review, with its subagents (`chatReadOnly`), which is read each turn, so it follows the stage. Each turn of a limited chat (`holdMode` and `createLimiter` in `turn.ts`):

- Sets `default`, the `agy` mode that asks before its own commands and edits, and refuses to run when `agy` offers no such mode.
- Answers every permission request itself and never asks the owner. Reads (`read`, `search`, `think`, `fetch`) and calls to the chat's own Visor tools over MCP get `allow_once`. Visor never answers `allow_always`, so `agy` keeps asking. Edits, deletes and moves need a file tool. Commands need the shell, and only ones `readOnlyRefusal` passes when files can't change, the same rule the workflow guard holds a review council's shell to. Anything else, `switch_mode` and unknown kinds included, gets `reject_once`, shows as a failed step with the reason, and is logged.
- Starts the prompt with a note saying what the chat allows, since Antigravity never sees Pi's system prompt.
- Stops the turn with an error when `agy` leaves `default` or completes a call it never asked about that the chat doesn't allow. That check comes after the fact, so it catches a change in `agy`, not the call.

The limits are only as good as `agy` asking. A live probe of `agy` 1.5.2's `default` mode hasn't been made, and an `agy` that stops asking fails limited chats loudly rather than running in them.

The workflow guard is a `beforeTool` hook, so it sees Visor's tools and never `agy`'s own commands and edits. In a stage that may change things, an unlimited Antigravity chat isn't held to the guard's other rules, such as pushes to the default branch or held pushes. The published models page says so.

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

## Google's terms

Antigravity's [Additional Terms](https://antigravity.google/terms/) allow running the unmodified harness through its supported interfaces (ACP, the CLI) and configuring it through supported mechanisms (modes, MCP servers, rules). They forbid using its OAuth tokens in third-party software, modifying or bypassing its runtime, using it as a raw model behind another agent loop, and sharing one person's entitlement. Visor keeps to them as follows, and changes here must too:

- **Credentials stay with `agy`.** Sign-in runs `agy`'s own `authenticate` over ACP. On a backend with no browser of its own, the package's patch has `agy` hand its Google link to Visor through a stand-in `BROWSER`, and the callback the owner pastes goes straight to `agy`'s own loopback listener without being kept or logged. Pi stores only the provider package's `MANAGED_AUTH_MARKER`, never a token. Visor makes no Google API call: usage is the Antigravity CLI's own headless `agy usage --json` (`usage.ts`, found the way terminal chats find `agy`), and models come from `session/new`. Sign-out removes `agy`'s token file, its `settings.json` auth choice and its Keychain entry, which deletes credentials without reading them.
- **Antigravity is the agent, never a model.** `relay.ts` hands the owner's message to the turn tool, and `agy` answers it with its own tools. Visor never runs a tool call `agy` emits as one of its own, and the provider package's `runtime.stream` model path is not used. Visor's tools reach `agy` only as an MCP server, with the chat's own tool set and guard.
- **The runtime stays as Google ships it.** The provider package installs the registry release after checking its signed hash, clears macOS's download quarantine on it and points `current` at it, and `patches/pi-antigravity-acp-provider@0.1.22.patch` changes only the package's own TypeScript, never `agy`. Tools are limited through ACP modes and permission answers. Environment changes tell `agy` where things are (proxy, certificates, credential store), stand in for the browser at sign-in, or silence a Python warning. The package writes `agy`'s default sign-in choice into its `settings.json` when there's none. `strayCleanup` deletes the `SKILL.md` `agy` writes into the owner's chat folder, not into its own files, and `removeOwnEntry` takes only Visor's old entry out of `mcp_config.json`. Visor's file tools refuse to write `agy`'s runtime or its `~/.gemini/antigravity-acp` folder in every chat (its `owned` rules in `sandbox/rules.ts`). A command in an unsandboxed chat isn't held back from them.
- **One person.** Linked instances, the iPhone and MCP clients all act as the owner, and the Discord bot answers only the owner (the account Discord says owns its application, or nobody if it doesn't say). Home Assistant voice and the wall frame still take input from whoever is in the house, so a chat can still have a non-owner's words in it. For those, a chat is marked `othersWrote` on its item when a non-owner's message goes in (`engine.message` with sender `other`, `ChatLimits` for a new chat, so chats it starts inherit it). The mark crosses to linked instances with a hand-off, a carried-on chat, a run and a message to a run (`LinkedChatRequestSchema`, `LinkedRunRequestSchema`). The turn tool reads the root chat's item and refuses there before `agy` starts, so the chat's subagents and council members are refused too, with the reason as the chat's failure and a log line. Other models keep working there. Nothing sets the mark at the source yet: whether voice and the frame mark their chats is an open owner decision.
- **The owner supervises.** Questions `agy` asks in an unlimited chat wait for the owner, and every step shows in the chat.

## Tests

`packages/antigravity/src/fake-agent.fixture.ts` replaces `agy` so no test contacts Google. It advertises `default`, `auto_edit`, and `yolo`, matching a live probe of `agy` 1.5.2, and asks before its command and edit in any mode but `yolo`.
