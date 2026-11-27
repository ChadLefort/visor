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
- **Pane ownership.** `fit` claims the pane via `session.own_block` at phone dimensions; closing the stream restores Mac size. If the Mac reclaims it, the phone scrolls horizontally.
- **Actions and keymap.** `POST /api/rex/sessions/:session/actions` runs Rex server methods, config actions route via `client.action`, and `client.keymap` populates the snippets panel.
- **Unix socket path quirk.** Bun's `ws+unix://` fails on paths containing spaces (such as `Application Support`), so the bridge symlinks the socket inside a backend-only folder.
- **Local Mac only.** `rex hosts` returns SSH addresses unreachable from iOS; other Macs connect through their own Visor instance.
- **Testing and demo.** Tests run against a temporary-socket Bun WebSocket fixture, never real Rex. `bun run dev:demo` uses an isolated home folder, so pass `REX_SERVER` to attach a Rex socket.

## On the phone

### Attachments and launching

- **Pasting images into agent CLIs.** Claude Code converts a pasted image path into `[Image #1]` only when pasted alone, so `TerminalSession.send(apart:)` writes each photo path and then the text 150 ms apart. The server stores these conversation-less uploads in `uploads/terminal`, where Settings > Terminal inspects and clears them.
- **Photos and videos.** The composer picks from camera or library, uploads to Visor, and pastes the path.
- **New agent CLIs.** `GET /api/terminals/agents` checks a 9-CLI allowlist (`pi`, `claude`, `codex`, `gemini`, `opencode`, `copilot`, `cursor-agent`, `amp`, `agy`) via `which` and launches in home, a project folder, or the current terminal or pane working directory (`here`). When any linked Visor has Rex, `+` offers a Visor shell, new Rex session, or new Rex window on each Rex machine; launching on another Visor switches the app to it.

### Terminal list, status and drag

- **Agent status.** Pane rows and their tab row show a spinner (working), `?` (waiting), red mark (error), check (done), or blank (idle). Programs emit OSC 7501, and `program_status` returns blocked if any record waits on you, else the program's own record (no id). Claude Code background tasks (like dev servers) count only when blocked; unknown states read as idle.
- **Live status stream.** `GET /api/rex/events` holds one Rex connection for all sessions and emits `status` events, serializing per-pane reads so slow replies don't overwrite newer ones. The phone refreshes on reconnect; multi-pane tabs show their opened pane's status on the tab row and the rest on pane rows.
- **Long-press menus.** Session rows offer open, add window, rename, and close (with window count); tab rows offer open, rename, split shown pane, and close; Home offers open or end shell. Backed by `session.destroy`, `set_label`, `close_window`, and `set_window_label`, refreshing even on failure.
- **Drag to combine.** Drag a pane or single-pane tab onto another tab in the same session to split on the dropped half (`session.move_block`), previewing the half and label (such as Split right). Multi-pane tabs drag via their pane rows.
- **Drag to new tab.** Dropping a pane on its session row moves it out of a split. Because `pane.move_to_new_tab` is Rex.app-only, the server opens a temp shell tab, moves the pane beside it, and closes the temp shell (rolling back on error); floating panes have no split to leave.
- **iOS 27 drag quirk.** The list uses scroll-view cards because `List` row drop destinations miss drags on iOS 27; outside `List`, moving immediately drags while holding still opens the menu.
- **Fallbacks and tests.** Long-press menus (Split with, Move to its own tab) and accessibility actions expose the same moves. Like the Jira board drag, there is no UI test; server moves test against the Rex fixture.

### Tabs, key bar and interaction

- **Terminal Chat View.** When a Rex pane runs a supported agent CLI (`pane.chatHarness != nil`, such as Claude Code, Codex, Pi, Antigravity, or OpenCode), the terminal toolbar shows its harness icon (`RexProgramMark`) beside `+` to flip into a native chat view (`TerminalChatView`) and an `apple.terminal` button to flip back. Chat View overlays the live `TerminalSurface` with an opaque `.screenBackground()` so toggling never drops or reconnects the Ghostty terminal, streams `GET /api/rex/blocks/:session/:block/chat/events` only while open, reuses the conversation transcript components (`UserBubble`, `AssistantMessage`, `ToolBatchView`, `ToolSheet`, `ThinkingRow`) and `ComposerCard` (sending prompts and `uploads/terminal` attachments through the shared `TerminalPromptSender` bracketed-paste helper, and interrupting with the harness's Escape or Ctrl-C byte), and surfaces a Liquid Glass banner above the composer whenever `status == .blocked` so interactive TUI prompts are one tap away.
- **Tabs grid.** Tapping a Rex terminal title opens a session-paged card grid of all panes. Multi-pane tabs appear as one panel headed by name, pane count, and the split layout preview on the right; in a split tab, the title also shows the split layout on the right (for switching panes) and the pane's position. Tapping a card opens that tab, dragging a card onto any other card's side splits or reorders it (`session.move_block`), and dragging a split pane onto the bottom session capsule breaks it out to its own tab.
- **Card screen snapshots.** Cards load from `GET /api/rex/blocks/:session/:block/screen`, reading the last 128 KB via `blob_read` (from the first full line) plus pane dimensions. This avoids streaming megabytes of scrollback or stealing phone size ownership from the active pane.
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
