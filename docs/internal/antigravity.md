# Antigravity

Antigravity is the agent in its chats, not a model Pi drives. Google allows a client to run its official `antigravity-acp` server and sign in through its own Google flow for one person's interactive use, so Visor sends it only what the owner types.

## One turn

1. The owner's message reaches Pi Durable as for any chat. `packages/antigravity/src/relay.ts` is the provider's stream: it ignores Pi's system prompt, tools and earlier turns and answers with a call to the `antigravity` tool, carrying the message, the model and a fingerprint of what Antigravity was sent. The call is offered to the chat through `modelTools` (`offerTurn`), the way `nothing_to_add` is.
2. The tool (`turn-tool.ts`) is the turn. It starts `agy` (`turn.ts`), resumes the chat's saved session or starts one, sets the permission mode, sends the message and streams text, thoughts, tool calls and plans into the tool's output and details. Durable owns it like any tool: Stop aborts it, a restart ends it as interrupted.
3. The next generation finds the tool's result and answers with its text, which is the reply. Nothing else reaches Google.

A session is saved per chat in the Pi agent folder's `antigravity-acp-provider/sessions.json`. `runTurn` (`turn.ts`) is the one place that decides: it resumes the saved session only while the fingerprint and the chat's folder match, and otherwise starts a new one. The fingerprint counts the calls to the turn whose result says the prompt was sent (`details.sent`, written just before the prompt), so a turn stopped while starting counts for nothing and one stopped after the prompt counts. A new session that replaces a saved one gets the kept conversation, which the tool reads from the transcript only then: the sent turns and the replies Antigravity gave. A chat with no saved session, as after a switch from another model, starts fresh.

The model gate in `apps/app/src/server/sandbox/native-tools.ts` refuses any request that isn't a generation of a chat outside the sandbox, so compactions and the like never reach it.

## What the chat shows

`snapshot-messages.ts` replaces the tool's call and result with the steps in the result's details (`apps/app/src/server/antigravity/messages.ts`): each of Antigravity's tools as an `mcp__antigravity__<kind>` call and result, each Visor tool it used as that tool. While the turn runs, its text is the streaming reply and its steps are live tools.

A question Antigravity asks (a permission request, or fixed choices) waits in the tool as `details.pending`. The snapshot shows it as a live tool named `permission` so the snapshot's shape doesn't change; the page asks it in place of the composer and posts the answer to `/tickets/:key/permission`. Visor never answers one itself. A restart ends the turn, so nothing stays pending.

## Permission modes

Visor chooses among the modes the session advertises (`session/new` `modes`) and keeps the last list in `antigravity-modes.json` in the profile, so a chat can choose before its first turn. `createAntigravity` owns that list: a turn updates it, and a short session started only to read it fills it in when nothing has. agy 1.5.2 offers `default`, `auto_edit` and `yolo`. The default is Antigravity's Turbo, shown as Full access, or the most permissive mode offered. `modes.ts` ranks them; the label and the choice are the server's.

## Visor's tools over MCP

`apps/app/src/server/mcp/agent-mcp.ts` serves `AGENT_MCP_TOOLS` (`packages/shared/src/tool-catalog.ts`) at `/mcp/agent`, only for this machine and with a token minted for the turn. A call runs as a nested call of the `antigravity` tool, so guards and hooks apply. ACP starts MCP servers over stdio, so the session is given `visor mcp-bridge` (the CLI from this checkout, the bundle or `VISOR_CLI_PATH`, never PATH), which relays to the endpoint. A CLI without the `mcp-bridge` capability gets no Visor tools.

## Interactive only

`interactiveOnly(provider)` in `packages/shared/src/agent-turn.ts` is the rule. The server marks each model with it, unattended model choice (`unattended-model.ts`) and subagent models refuse it, the pickers for runs nobody watches leave it out, and the tool itself refuses a conversation that isn't a plain chat the owner is in, one an agent started (`start_chat` refuses an Antigravity model too), and any call whose triggering entry isn't the owner's own message, like a subagent's report. The Gemini API key sign-in is passed to the turn and used to authenticate.

## Tests

`packages/antigravity/src/fake-agent.fixture.ts` stands in for `agy`. No test reaches Google. The modes agy 1.5.x advertises over ACP were taken from the package's docs and T3 Code's notes, not from a live session, so `modes.ts` treats `yolo`, `turbo` and a name containing Turbo as Full access.
