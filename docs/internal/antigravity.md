# Antigravity

Antigravity is the agent wherever it's picked, not a model Pi drives. Visor runs Google's own `antigravity-acp` server, lets it sign in with its own Google flow and sends it only the message that started the turn. Visor adds no system prompt, tool list or earlier messages.

## One turn

1. A message reaches Pi Durable as for any chat. `packages/antigravity/src/relay.ts` is the provider's stream: it ignores Pi's system prompt, tools and earlier turns and answers with a call to the `antigravity` tool, carrying the message, the model and a fingerprint of what Antigravity was sent. The call is offered to the chat through `modelTools` (`prepareChat`), the way `nothing_to_add` is.
2. The tool (`turn-tool.ts`) is the turn. It uses the chat's running `agy` or starts one (`turn.ts`), resumes the chat's saved session or starts one, sets yolo mode, sends the message and streams text, thoughts, tool calls and plans into the tool's output and details. Durable owns it like any tool: Stop aborts it, a restart ends it as interrupted.
3. The next generation finds the tool's result and answers with its text, which is the reply. Nothing else reaches Google.

A session is saved per chat in the Pi agent folder's `antigravity-acp-provider/sessions.json`. `runTurn` (`turn.ts`) is the one place that decides: it resumes the saved session only while the fingerprint and the chat's folder match, and otherwise starts a new one. The fingerprint counts the calls to the turn whose result says the prompt was sent (`details.sent`, written just before the prompt), so a turn stopped while starting counts for nothing and one stopped after the prompt counts. A new session that replaces a saved one gets the kept conversation, which the tool reads from the transcript only then: the sent turns and the replies Antigravity gave. A chat with no saved session, as after a switch from another model, starts fresh.

The model gate in `apps/app/src/server/sandbox/native-tools.ts` refuses any request that isn't a recorded turn of a conversation outside the sandbox, so compactions and titles never reach Antigravity.

## What the chat shows

`snapshot-messages.ts` replaces the tool's call and result with the steps in the result's details (`apps/app/src/server/antigravity/messages.ts`): each step shows as the Visor tool whose card fits it, in one mapping (`visorCall`): `execute` as `bash`, `read` as `read`, an edit with diff content as `edit`, `search` as `grep`, `fetch` as `web_fetch`, a plan as `checklist`, and a call named for a tool Visor hands out over MCP as that tool. Anything else is `mcp__antigravity__<kind>`, a plain tool card. The clients draw them as they draw any call, so there is nothing to map on the iPhone. How agy titles a call to one of Visor's MCP tools is unverified.

A question Antigravity asks (a permission request, or fixed choices) waits in the tool as `details.pending`. The snapshot carries it as `permission`; the page asks it in place of the composer and posts the answer to `/tickets/:key/permission`. Visor never answers one itself. A restart ends the turn, so nothing stays pending.

## Permissions

Every session runs in `yolo`, the most permissive mode agy offers (`runUnprompted` in `turn.ts`), with no choice per chat. Visor answers nothing itself. Whatever agy still asks goes to the owner as the snapshot's `permission`.

## One server per chat

Starting agy costs about 1.5 s to spawn and initialize and 1.5 to 4 s to open a session. A turn that follows another of the same chat reuses the chat's server instead (`live.ts`), unless a sign-out, a sign-in or the chat's removal came while it ran (a server opened before a closing is closed, not kept): it carries on only while the folder, the sign-in and what Antigravity was sent still match, and is closed on Stop or a failed turn, after five idle minutes, when the chat is removed, on sign-in and sign-out, and at shutdown.

## Visor's tools over MCP

The server is one MCP endpoint, documented in [Visor's MCP server](mcp.md). Every session is given it as an HTTP server by URL, its chat's own (`{ type: 'http', name: 'visor', url: '/api/mcp/chats/<id>', headers: [] }`) when the agent advertises `mcpCapabilities.http`. agy 1.5.2 advertises HTTP and SSE. It didn't connect to the endpoint when only `session/new` ran, and a quota-free probe can't tell more, so the first turn on a real account is where its `tools/list` shows up.

### In Antigravity's own config

Signing in adds a `visor` entry (`{ serverUrl }`) to Antigravity's own MCP config, `~/.gemini/config/mcp_config.json` (Google's MCP page lists it as the global file of the agy CLI and the IDE; it doesn't print the app's path, only a Copy Config File Path button), so the app and the CLI reach Visor's tools too. `tools-link.ts` owns it: it edits with `jsonc-parser` so other entries, comments and formatting stay, changes nothing while the entry already points at the endpoint, and sign-out removes only that entry. Only a backend on the app's own profile syncs it, so a worktree's or a test's never moves it, and a sign-out takes out an entry only when it names this backend's own address. The write goes through a link, so a stowed config stays one. A config that can't be read or written never fails the sign-in; the card says why.

## Existing chats and compaction

`configureModel` (`prepare.ts`) is `configure` for every conversation that takes a model, a subagent's included: on Antigravity it offers the turn tool and turns Visor's own compaction off, on any other model it undoes both. `fitAntigravityChats` runs the same fitting once at startup over the board's chats on Antigravity, for the ones made while it was only a model.

A manual `/compact` is sent to Antigravity as a message of a normal turn (`compact` in `engine.ts`), so it summarizes its own session. Nothing else Visor writes reaches it: `native-tools.ts` refuses every generation of an Antigravity model that no recorded turn of a conversation made, which covers Visor's own compaction, titles, and any other call of the chat's model.

## Waiting on the owner

The snapshot carries the pending question as `permission` (`readPending` in `messages.ts`), and the ticket reads `waiting` with the question as its text while one is pending, so the chat shows in Needs you and takes the same push path as any question. Replies go to `/permission`, never as chat messages.

## Tests

`packages/antigravity/src/fake-agent.fixture.ts` stands in for `agy`. No test reaches Google. agy 1.5.2 advertises `default`, `auto_edit` and `yolo`, which a live probe showed; the fake agent offers the same.
