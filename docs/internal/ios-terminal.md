# iPhone terminal

Researched and started 2026-11-20. The iPhone app has a real terminal: a shell in a conversation's folder, run by Visor's backend, and the terminals in the owner's Rex sessions. A bar over the phone's keyboard holds the keys iOS leaves out.

## How it works

- **libghostty-vt emulates, and the app draws.** Full libghostty doesn't build for iOS any more. libghostty-vt does, as an xcframework with device and simulator slices, and it has everything but the drawing: the parser, the screen and scrollback, a render state, key and mouse encoders, selection, search and snapshots.
- **Core Text draws, for now.** A `UIView` walks the render state's dirty rows. That's enough for a phone's 40 to 60 columns, and a Metal renderer can replace it without touching anything else.
- **Visor's shells need no backend change.** `/api/terminals/:id` already runs a login shell on a PTY in a conversation's folder, for the web app. The phone uses the same SSE stream and POSTs, with `VisorClient`'s cookie, `Origin` and paired CA.
- **Rex goes through Visor.** Rex listens on a Unix socket only, so the backend on the same Mac bridges it, in the same SSE and POST shape as Visor's shells. Rex's stream starts with a snapshot in libghostty-vt's own format, which the phone restores directly.

## libghostty on iOS

| Piece                                | iOS today                                                                                                                                                                                                         |
| ------------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| libghostty (`ghostty.h`, GhosttyKit) | macOS only. `GhosttyXCFramework.zig` builds macOS slices alone, and `Config.zig` says lib-vt is the only thing still built for iOS. Its surface also owns a PTY and a child process, which an iOS app can't have. |
| libghostty-vt (`ghostty/vt.h`)       | Builds for iOS arm64, the arm64 simulator (deployment target iOS 13) and macOS universal, into `ghostty-vt.xcframework`. Its C ABI is stable from 1.0; the pinned commit is library version 1.0.2.                |

**Building it.** Ghostty's own build does it:

```sh
zig build -Demit-lib-vt -Demit-xcframework=true -Doptimize=ReleaseFast
```

- Zig 0.17.1, which Ghostty's `build.zig.zon` names as its minimum. Homebrew's `zig` is that version today.
- Xcode, for `xcodebuild -create-xcframework` and the iOS SDKs. Run it with `DEVELOPER_DIR` set to Xcode when `xcode-select` points at the Command Line Tools.
- `bun run ios:ghostty` does all of it at a pinned commit and puts the result in `apps/ios/GhosttyVT/ghostty-vt.xcframework`. The build takes about three minutes, and the framework is about 51 MB, so it's git-ignored.

**License.** MIT, `Copyright (c) 2024 Mitchell Hashimoto, Ghostty contributors`. The app's notices need it when the app ships.

**Swift.** The xcframework's module is `GhosttyVt`, and Swift calls the C API directly. What the app builds on it:

| Need           | From libghostty-vt                                                                                   | In the app                                                                             |
| -------------- | ---------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------- |
| State          | `ghostty_terminal_new`, `ghostty_terminal_vt_write`, resize, scroll                                  | One `Terminal` class owning the handle, on the main actor                              |
| Drawing        | `render.h`: dirty rows, cells, styles, resolved colors, the cursor, the selection                    | A Core Text `UIView`; Metal later, behind the same view                                |
| Keys           | `key.h`'s encoder, which follows cursor-key and Kitty keyboard modes                                 | The bar and hardware keys go through it, never a hand-written escape table             |
| Paste          | `ghostty_terminal_paste`, with bracketed paste and the unsafe-paste check                            | Paste on the bar and the edit menu                                                     |
| Replies        | The effects callback for what a program asks the terminal, like device attributes and cursor reports | Written back to Visor's shells; never to Rex, whose own emulator already answers       |
| Selection      | `selection.h` and the selection gesture API: word, line, command output                              | Selecting from the menu, with Copy on the bar                                          |
| Snapshots      | `snapshot.h`: restore a whole terminal, and where the snapshot ends in a stream                      | How a Rex terminal opens                                                               |
| IME, dictation | Nothing; it's the view's job                                                                         | `UITextInput` with marked text is the follow-up. Dictation types through the bar's mic |

The web app already works this way: `ghostty-web` is libghostty-vt in WebAssembly with its own canvas renderer.

## What the terminal connects to

### Visor's shells

The routes the web app's terminal panel uses, unchanged:

| Route                            | Does                                                                                         |
| -------------------------------- | -------------------------------------------------------------------------------------------- |
| `POST /api/terminals/:id/open`   | Starts a login shell, or finds the running one, at a size. Answers the folder it runs in.    |
| `GET /api/terminals/:id/events`  | SSE: `data` with JSON-quoted text, then `exit`. Each connection starts with the last 256 KB. |
| `POST /api/terminals/:id/input`  | `{ data }`, what's typed or pasted                                                           |
| `POST /api/terminals/:id/resize` | `{ cols, rows }`                                                                             |
| `POST /api/terminals/:id/close`  | Hangs up the shell                                                                           |

`:id` is a conversation's key, `home` or a Code terminal. Authentication is the session cookie, and every POST carries `Origin`, exactly as `VisorClient` already sends them.

- **Reconnecting.** The first `data` event after each connect is the replay, so the terminal resets before writing it.
- **Replies.** A program's queries get answers written back through `/input`, but not while the replay is being written, or old queries would type into the shell.
- **Input order.** POSTs go one at a time, and keys typed meanwhile batch into the next one, as `wireInput` does on the web.
- **Size.** The view's columns and rows go to `/open` and then to `/resize` on every layout change, rotation or font size change.

Each keystroke is an HTTP request over a kept-alive connection, as on the web app, and that's quick on the LAN. A WebSocket would halve the round trip, but Visor's server has no WebSocket routes, so that waits until typing feels slow.

### Rex

Rex documents its whole API at `/llms.txt` on its socket:

- **Control.** A WebSocket at `/api/control`, subprotocol `rex.control.v1`, JSON requests and events. `session.list`, `session.view` and `session.list_blocks` list what there is. `com.superlogical.terminal.write` types, `resize` and `set_theme` change the block, and `data.connect` gives a one-time ticket for a block's stream.
- **Data.** A WebSocket at `/api/data`, subprotocol `rex.data.terminal.v1`. A 17-byte HELLO with the ticket, a 32-byte WELCOME with a resume token and a channel nonce, then the stream. A dropped stream resumes within 60 seconds with the byte count.
- **The stream.** First a snapshot in libghostty-vt's format, then the program's output, with Rex's own messages as `ESC _ rex1;<nonce>;<json> ESC \` for `resize`, `theme` and `child_exited`.
- **Who can connect.** The local Unix socket, and the server's own Tailscale node when it's turned on. A Rex host in `rex hosts` is an SSH address the `rex` command tunnels through, not something a phone can open.

Checked on 2026-11-20 against Rex 0.1.0-preview.19, API revision 14, with a throwaway session: the snapshot restored in this branch's libghostty-vt, `SOURCE_OFFSET` put its end on the first `rex1` message, and the screen read back right.

**The Visor backend bridges its own Mac's Rex.**

| Route                                        | Does                                                                                                                                    |
| -------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------- |
| `GET /api/rex/sessions`                      | The sessions, their windows and terminal blocks, from `session.list` and `session.view`                                                 |
| `GET /api/rex/blocks/:session/:block/events` | SSE: one `snapshot` (base64), then `resize`, `theme` and `data` (base64) in stream order, and `exit`                                    |
| `POST /api/rex/blocks/:session/:block/input` | `{ data }` through `com.superlogical.terminal.write`                                                                                    |
| `POST /api/rex/blocks/:session/:block/fit`   | `{ cols, rows }`: the stream's own Rex connection takes the block with `session.own_block` the first time, then resizes it to the phone |

- **One Rex connection per viewer.** Each stream opens its own control and data connections and closes them with 1000, which ends the Rex client and its stream. Rex refuses a second stream to one client.
- **The server reads Rex's messages.** It checks the nonce, strips them out and sends them as their own events, so the phone never mistakes a program's look-alike for one.
- **The snapshot is binary.** Everything before the first `rex1` message is the snapshot, sent base64 in one event. A long scrollback is many megabytes, so this stream's backlog limit is higher than the shells' 1 MB.
- **The phone takes the pane it shows.** Rex sizes a terminal to its owner's request. Each stream claims its pane at the phone's size, and when the stream closes, as when the phone moves to another pane or leaves the app, Rex gives it back to the Mac at the Mac's size. If the Mac takes it back meanwhile, the phone draws the Mac's size and scrolls sideways.
- **Only the backend's Mac.** Rex sessions on another Mac come through that Mac's own Visor, or through Rex's Tailscale node later.
- **Bun and the socket.** Bun opens `ws+unix://`, but not to a path with a space in it, and Rex's socket is in `Application Support`. The bridge links it from a folder only the backend can read.
- **Tests use a fixture.** A small Bun WebSocket server on a temporary socket plays Rex's handshake and stream. Nothing tests against a real Rex.

**Direct from the phone, later.** With `rex server tailscale enable` and the phone on the tailnet, the app could open Rex's WebSockets itself, signed in by its Tailscale identity. It needs the Tailscale app on the phone and Rex's access rules, and it skips Visor's sign-in, so it waits for the owner to want it.

## On a phone

**The bar** floats over the terminal's foot in Liquid Glass, and rides up with the keyboard:

- **Keys.** The snippets key comes first. Ctrl and Alt hold for the next key, and a long press locks them until they're tapped again. Esc, Tab and Shift Tab sit beside them, all named in words. The row scrolls, and the d-pad, the composer and the keyboard buttons stay put.
- **Paste, and Copy** while text is selected.
- **Dictation** types what the owner says straight into the terminal.
- **The keyboard** shows and hides from the bar's last button.

**The d-pad** floats over the terminal and drags anywhere, and the lock pins it there. Each arm repeats its arrow while held, faster the longer it's held. Backspace, Return and clear sit beside it.

**The composer** takes the bar's place. It's the chat's card, so the phone's own keyboard, corrections and dictation work in it. Send types the text and presses Return. Photos from + go to `/api/uploads` on the same Mac as the terminal. Send pastes each photo's path on its own and types a space after it, then pastes the text. Claude Code turns a pasted image path into `[Image #1]`, but only when that paste arrives alone. A path in the same paste as the text stays plain text, so `TerminalSession.send(apart:)` sends each piece as its own write, 150 ms apart. These uploads belong to no conversation, so deleting a chat doesn't remove them. `>_` goes back to the keys.

**The snippets panel** opens from the bar in groups. Shell holds the owner's saved commands, each with a name and the text it types, with or without Return. Agents holds the keys agent CLIs use, like ctrl c to stop and esc, esc to rewind. Rex holds the owner's Rex keys. The owner adds, edits and reorders snippets in a sheet, and the phone keeps them.

**Beyond the bar:**

- **Pinch**, or the menu's Larger and Smaller text, changes the font size between 9 and 24 points. The terminal resizes to the new columns and rows, and the phone remembers the size.
- **Colors** follow Visor's theme: its terminal colors when it has them, and colors built from its palette when it doesn't, as the web app does.
- **Scrolling.** A swipe scrolls the scrollback. New output brings the view back to the bottom only when it was already there.

## Where it stands

Built:

- `bun run ios:ghostty` builds the xcframework at a pinned commit, and `apps/ios/GhosttyVT` wraps it as `TerminalCore`, with tests that `bun run test:swift` runs.
- **Terminal** in the sidebar and the palette lists a shell in Visor's home folder and every Rex terminal on Visor's machine. `visor://terminal/<id>`, `visor://terminals` and `visor://rex/<session>/<block>` open them.
- Shells and Rex share one transport (`VisorKit/Terminal/TerminalTransport.swift`). A dropped stream waits a second, doubles up to 30, and starts over once a connection holds. A stream Visor refuses stops with Visor's message.
- A Visor shell resizes to the phone and answers a program's queries.
- Rex goes through `/api/rex`: the session list, a terminal's stream restored from its snapshot, and typing. The pane on screen takes the phone's size and fills the screen, and goes back to the Mac's size when the phone moves on.
- Rex works as it does on the Mac. The title is a menu of the session's tabs, each drawn as a small picture of its panes, then the other sessions. **All sessions** draws every tab, and tapping a pane in a picture opens it. A strip under the title moves between the tab's panes by tap or swipe.
- The snippets panel's **Rex** group does what the owner's keys do and shows them, like `ctrl b, %` for split right. `client.keymap` reads them from the owner's config, so the tiles follow it: split, close, zoom, balance, next and previous pane, new, next and previous tab, a numbered session, and the config's popups.
- Pane and tab keys are the Rex app's own actions, so the server can't run them for the phone. `POST /api/rex/sessions/:session/actions` runs each with Rex's server methods instead: `session.new_split`, `block.close`, `session.zoom_block`, `session.resize_pane` for balance, `session.focus_*` and `session.new_window`. Config actions, like the popups and `session_new_numbered`, go through `client.action`, which runs them for whichever client asks.
- **New Pi**, **New Claude Code**, **New Codex** and any other agent CLI on Visor's machine start in a new terminal from the Agents group or the terminal list's +. `GET /api/terminals/agents` lists the ones `which` finds on the owner's PATH, Pi first. The owner picks where it starts: here, home or a project, never a folder the phone names itself. A Visor shell starts through `POST /api/terminals/agents`, and a Rex terminal opens a new tab running it.

Not yet:

- **IME and marked text.** Typing goes through `UIKeyInput`, so keyboards that compose characters, like Japanese kana to kanji, don't work yet.
- **Metal.** Core Text redraws the whole viewport on each change, which is fine at a phone's size.
- **A conversation's terminal.** `visor://terminal/<key>` opens one, but nothing in a conversation links to it yet. The composer's `>_` stays shell mode for the agent.

Things that need the owner:

- **Building the framework.** Every Mac that builds the app runs `bun run ios:ghostty` once, with Zig 0.17.1 from Homebrew, or copies `ghostty-vt.xcframework` from a Mac that has.
- **Rex in the demo.** `bun run dev:demo` gives Visor its own home folder, so it finds no Rex unless `REX_SERVER` names the socket.
- **Rex on other Macs.** Through each Mac's Visor, or Rex's Tailscale node.
