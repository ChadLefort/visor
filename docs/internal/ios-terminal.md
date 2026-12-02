# iPhone terminal

The iPhone app's terminal runs Visor backend login shells in conversation folders and bridges Rex sessions on the backend's Mac. A keyboard accessory bar supplies keys iOS omits.

## How it works

- **libghostty-vt emulates, Core Text draws.** Full libghostty is macOS-only and owns a PTY and child process, which iOS forbids. `libghostty-vt` compiles for iOS with parser, screen, scrollback, render state, key encoder, selection, and snapshots (matching the web's `ghostty-web` WASM build). Core Text draws the viewport on each change (fast enough at 40 to 60 columns; Metal can swap in behind the same view).
- **Key encoding.** Input passes through `libghostty-vt`'s encoder rather than a custom escape table, supporting cursor-key and Kitty keyboard modes.
- **Visor shells.** Reuses `/api/terminals/:id/{open,events,input,resize,close}` (`:id` is a conversation key, `home`, or a Code terminal) with `VisorClient`'s cookie, `Origin`, and paired CA.
- **Rex bridge.** Rex listens on a local Unix socket, so the backend bridges it at `/api/rex` using the same SSE and POST transport (`VisorKit/Terminal/TerminalTransport.swift`).

## Building libghostty-vt

```sh
bun run ios:ghostty
```

- Run once per Mac (or copy `ghostty-vt.xcframework`) to build the commit pinned in `tooling/ios-ghostty.ts` into git-ignored `apps/ios/GhosttyVT/ghostty-vt.xcframework/` (along with `.build/`; ~3 min, ~51 MB).
- Requires Zig 0.17.1 (`zig` via Homebrew) and Xcode (set `DEVELOPER_DIR` if `xcode-select` points to Command Line Tools).
- `apps/ios/GhosttyVT` wraps the Swift module `GhosttyVt` as `TerminalCore` (tested by `bun run test:swift`).
- Licensed MIT (Mitchell Hashimoto and Ghostty contributors); include in app notices before shipping.

## Shell rules

- **Reset on reconnect.** The first `data` event replays the last 256 KB, so reset the terminal before feeding it.
- **Suppress replay queries.** Write terminal query replies (device attributes, cursor reports) back to `/input` only after replay finishes so old queries don't type into the shell. Never reply for Rex, whose emulator already responds.
- **Serialize input.** Send one POST at a time and batch keys typed in flight, matching `wireInput` on the web.
- **Track view size.** Call `/open` then `/resize` on layout, rotation, or font size changes.
- **HTTP transport.** Keystrokes use HTTP keep-alive because Visor has no WebSocket routes yet; add WebSockets only if typing lags.

## Rex rules

Rex serves API docs at `/llms.txt` on its socket, using a control WebSocket (`rex.control.v1`) and data WebSocket (`rex.data.terminal.v1`) starting with a `libghostty-vt` snapshot (verified against Rex 0.1.0-preview.19, API rev 14).

- **One connection per viewer.** Each stream opens dedicated control and data sockets and closes with code 1000 (Rex rejects duplicate streams per client).
- **Nonce validation.** The server checks message nonces and splits `resize` and `exit` into distinct SSE events so program output cannot spoof them (`theme` messages mark snapshot end and are discarded).
- **Binary snapshots.** Bytes before the first `rex1` message are sent base64 in one event. Long scrollback reaches megabytes, so Rex streams allow a larger backlog than shells' 1 MB cap.
- **Pane ownership.** Rex sizes a pane only for its owner, so each `fit` claims the pane via `session.own_block` before sizing it to the phone; a size the phone asks for, as when its keyboard opens, takes the pane back from a Mac that reclaimed it. Closing the stream restores Mac size. While the Mac holds it, the phone draws the bottom rows of the Mac's taller grid and scrolls horizontally across a wider one.
- **Actions and keymap.** `POST /api/rex/sessions/:session/actions` runs Rex server methods, config actions route via `client.action`, and `client.keymap` populates the snippets panel.
- **Unix socket path quirk.** Bun's `ws+unix://` fails on paths containing spaces (such as `Application Support`), so the bridge symlinks the socket inside a backend-only folder.
- **Local Mac only.** `rex hosts` returns SSH addresses unreachable from iOS; other Macs connect through their own Visor instance.
- **Testing and demo.** Tests run against a temporary-socket Bun WebSocket fixture, never real Rex. `bun run dev:demo` uses an isolated home folder, so pass `DEMO_REX_SERVER` to attach a throwaway Rex socket; it ignores the `REX_SERVER` your shell exports.

## On the phone

### Attachments and launching

- **Pasting images into agent CLIs.** Claude Code converts a pasted image path into `[Image #1]` only when pasted alone, so `TerminalSession.send(apart:)` writes each photo path and then the text 150 ms apart. The server stores these conversation-less uploads in `uploads/terminal`, where Settings > Terminal inspects and clears them.
- **Photos and videos.** The composer picks from camera or library, uploads to Visor, and pastes the path.
- **New agent CLIs.** `GET /api/terminals/agents` checks a 9-CLI allowlist (`pi`, `claude`, `codex`, `gemini`, `opencode`, `copilot`, `cursor-agent`, `amp`, `agy`) via `which` and launches in home, a project folder, or the current terminal or pane working directory (`here`). When any linked Visor has Rex, `+` offers a Visor shell, new Rex session, or new Rex window on each Rex machine; launching on another Visor switches the app to it.

### Terminal list, status and drag

- **Agent status.** Pane rows and their tab row show a spinner (working), `?` (waiting), red mark (error), check (done), or blank (idle). Programs emit OSC 7501, and `program_status` returns blocked if any record waits on you, else the program's own record (no id). Claude Code background tasks (like dev servers) count only when blocked; unknown states read as idle.
- **Live status stream.** `GET /api/rex/events` holds one Rex connection for all sessions and emits `status` events, serializing per-pane reads so slow replies don't overwrite newer ones. Any event Rex sends about a pane also rereads its foreground program, and a change emits `program` with the pane's block, which makes the phone read the sessions again so a pane that just started an agent CLI gets its chat view without polling. The phone refreshes on reconnect; multi-pane tabs show their opened pane's status on the tab row and the rest on pane rows. Each pane in the sessions list carries the `paneKey` the server uses for presence, so the phone never builds it.
- **Long-press menus.** Session rows offer open, add window, rename, and close (with window count); tab rows offer open, rename, split shown pane, and close; Home offers open or end shell. Backed by `session.destroy`, `set_label`, `close_window`, and `set_window_label`, refreshing even on failure.
- **Hold to move.** Holding a pane row or a single-pane tab row opens its menu; moving from there lifts the pane into a full-screen overlay (`RexPaneMoveView`, the system drag's drop destination) that draws each of the session's tabs at its true split. Over another pane, the half nearest the finger is where it goes (`session.move_block`); out in the open, a pane in a split moves to its own tab; its own dashed spot or the strip at the bottom puts it back. The strip names the move and draws the tab it makes, worked out on the phone (`RexSplit`, rebuilt from the panes' rectangles) rather than waiting on Rex. The tabs grid keeps its card drag.
- **Drag to new tab.** Moving a pane to its own tab takes it out of a split. Because `pane.move_to_new_tab` is Rex.app-only, the server opens a temp shell tab, moves the pane beside it, and closes the temp shell (rolling back on error); floating panes have no split to leave.
- **iOS 27 drag quirk.** The list uses scroll-view cards because `List` row drop destinations miss drags on iOS 27; outside `List`, moving immediately drags while holding still opens the menu.
- **Fallbacks and tests.** Long-press menus (Split with, Move to its own tab) and accessibility actions expose the same moves. Like the Jira board drag, there is no UI test; server moves test against the Rex fixture.

### Tabs, key bar and interaction

- **Terminal Chat View.** When a Rex pane runs a supported agent CLI (`pane.chatHarness != nil`, such as Claude Code, Codex, Pi, Antigravity, or OpenCode), the terminal toolbar shows its harness icon (`RexProgramMark`) beside `+` to flip into a native chat view (`TerminalChatView`) and an `apple.terminal` button to flip back. Chat View overlays the live `TerminalSurface` with an opaque `.screenBackground()` so toggling never drops or reconnects the Ghostty terminal, streams `GET /api/rex/blocks/:session/:block/chat/events` only while open, reuses the conversation transcript components (`UserBubble`, `AssistantMessage`, `ThinkingTrace`, `ToolBatchView`, `ToolSheet`, `ThinkingRow`) and `ComposerCard`, shows one model chip that reads the model and thinking level and opens the same model sheet as Visor's chats (`ModelChipLabel`, `ModelSheet`, `ThinkingLevelsSection`, `ModelRow`) with the harness's levels from `TERMINAL_CHAT_COMMANDS` in the contract, and surfaces a Liquid Glass banner above the composer whenever `status == .blocked` so interactive TUI prompts are one tap away.
- **Chat paging.** The server sends a chat stream only the latest `limit` messages, so each new one pushes the oldest out of its window. `TerminalChatHistory` keeps showing those, up to the server's most, until the agent's session or the subagent shown changes, or a window no longer meets them (the web's `chat-history.ts` keeps the same rules, both reading `chat-history.fixtures.json`). `TERMINAL_CHAT_LIMITS` sizes the first window and each page after it, and coming within `loadAheadScreens` screens of the top asks for the next, so it lands before the reader gets there. `TerminalChatHistory.addedEarlier` says a window put messages before those shown, and unless the view sits at the very end, the transcript moves UIKit's scroll offset by the content's growth as UIKit takes the new size (`EarlierPageKeeper`): a SwiftUI scroll request would land a frame after the page is drawn, is dropped mid-drag and ends a fling. The loading row keeps its height, the transcript is an eager `VStack` of `Equatable` rows that only a changed entry draws again, and the scroll view anchors size changes to the bottom only while following the latest. The web keeps the same pages and distance, shows its loading note over the messages, and before paint moves `scrollTop` by as far as its first surviving row moved. The terminal screen owns the chat's model, so closing and opening the chat keeps what it loaded.
- **Subagents.** Each transcript adapter that can find a session's subagents lists them through `subagents(session, home)`, read like sessions of the same harness: Claude Code's `<session>/subagents/agent-<id>.jsonl` with the type, description and `finished` of `agent-<id>.meta.json` beside it (one the owner interrupted never gets `finished`, so its transcript ending on the interruption reads as done), Antigravity's `conversation_summaries.db` rows naming the session as `parent_conversation_id` (agent name and run status), OpenCode's sessions with the session as `parent_id` (its agent and whether its last reply finished), and Codex's rollouts whose `session_meta` source is a `thread_spawn` of the session (nickname or role, and its last turn event). Pi records none: its sessions name no parent, and subagents come only from extensions with their own stores. The snapshot carries the session's `agents` (`TerminalChatAgentSchema`, with `running` or `done` carried to iOS in the contract) and the `agentId` it shows, and the stream takes `agentId` as it takes `sessionId`; an id the session no longer has shows the session's own transcript. A subagent's snapshot is only read: it has no `question` or `promptId`, its `status` is its own state, and the web and phone hide the composer while it shows. The switcher (`TerminalAgentSwitcher` on both) sits at the chat's top right only while the session has subagents, and picking one starts the chat over from its latest page, as picking a session does.
- **Typing into agents.** The phone never encodes keys for an agent. Prompts, attachment paths, question answers and the harness's interrupt key go to `POST .../keys` (`/api/terminals/:id/keys` or `/api/rex/blocks/:session/:block/keys`) as `TerminalChatKeyStep`s (`paste` text or a named `key`). The server alone turns them into bytes (bracketed paste with control characters stripped, Return, Escape, Ctrl-C, Down, Space) and spaces the writes: 150 ms after a paste, so a TUI reads a pasted path as an image and doesn't drop the Return after it, and 60 ms after a key.
- **Answering a blocked prompt.** While a pane is blocked, its chat snapshot carries a `promptId`: the first 16 hex characters of sha256 of the pane key and the parsed question and options or pending tool call, or the bottom of the screen when Visor parsed nothing. Allow and Deny post `/respond` with that id, and the server answers `{ ok: false, stale: true }` once the pane is not blocked or shows another prompt, which the phone reports instead of typing into whatever is asking now.
- **Switching sessions.** Picking an earlier session from the chip resumes it in the terminal only for a harness with a direct resume command (Claude Code). For the others, or while the agent works, it opens the harness's own `/resume` picker in the terminal, so the chat never shows a session the terminal isn't running.
- **Tabs grid.** Tapping a Rex terminal title opens a session-paged card grid of all panes. Multi-pane tabs appear as one panel headed by name, pane count, and the split layout preview on the right; in a split tab, the title shows the pane's position, and a sideways swipe on it moves through the window's panes in reading order (left to right, then down, floating panes last; a swipe left goes to the next and right to the previous, without wrapping). The layout preview, there and in a split tab's row in Terminals, is one control: a tap does nothing, and holding it opens the window's panes large over everything (`RexPanePeek`, an overlay since a cover would cancel the held touch), where sliding onto a pane and letting go, or tapping one, switches to it. Tapping a card opens that tab, dragging a card onto any other card's side splits or reorders it (`session.move_block`), and dragging a split pane onto the bottom session capsule breaks it out to its own tab.
- **Card screen snapshots.** Cards load from `GET /api/rex/blocks/:session/:block/screen`, reading the last 128 KB via `blob_read` (from the first full line) plus pane dimensions. This avoids streaming megabytes of scrollback or stealing phone size ownership from the active pane. Each card draws the pane as the phone's own terminal shows it (`TerminalPreview`): the columns the live canvas fits at the phone's text size, scaled to the card's width, keeping a wider pane's leftmost columns and ending at its lowest row in use, so a desktop-wide pane is cropped rather than shrunk.
- **Key bar and composer visibility.** Both show only while focused (terminal keyboard, composer, snippets, or dictation). Swiping down dismisses the keyboard; tapping restores it (to the composer while composing). The composer hides rather than unmounting so drafts and attachments survive, and closing sheets or pickers restores focus.
- **Key bar layout.** Three capsules (left-pinned, scrolling middle, right-pinned), customizable in Settings > Terminal. Defaults pin composer and snippets on the left, and arrow key and keyboard toggle on the right where the stick has room.
- **Arrow key.** Tap opens a floating pad (with arrow keys, Backspace, Return, and a Kitty-aware New line key); hold or slide turns it into a repeating joystick (`KeyRepeat`).
- **Text selection.** Long press selects a word, dragging extends, release offers Copy, end handles adjust, and tapping or scrolling clears.
- **Deep links and reconnects.** Routes are `visor://terminal/<id>`, `visor://terminals`, and `visor://rex/<session>/<block>`. Reconnects back off from 1 s to 30 s and reset once stable; server refusals stop with Visor's error message.

## Not yet

- **IME and marked text.** Input uses `UIKeyInput`, which breaks composing keyboards (such as Japanese); switch to `UITextInput`.
- **Metal renderer.** Core Text currently redraws the viewport on every change.
- **Conversation terminal link.** `visor://terminal/<key>` works, but conversations don't link to it yet.
- **Direct Rex over Tailscale.** Would bypass Visor auth and require the Tailscale app; deferred.
