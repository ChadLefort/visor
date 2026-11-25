# iPhone terminal

The iPhone app's terminal: a login shell in a conversation's folder, run by Visor's backend, and the terminals in the owner's Rex sessions on Visor's Mac. A bar over the keyboard holds the keys iOS leaves out.

## How it works

- **libghostty-vt emulates, the app draws.** Full libghostty is macOS only, and its surface owns a PTY and child process, which an iOS app can't have. libghostty-vt builds for iOS and has everything but drawing: parser, screen, scrollback, render state, key encoder, selection, snapshots. The web app's `ghostty-web` is the same library in WebAssembly.
- **Core Text draws**, walking the render state's dirty rows. Fine at 40 to 60 columns. Metal can replace it behind the same view.
- **Keys go through libghostty-vt's encoder**, never a hand-written escape table, so cursor-key and Kitty keyboard modes work.
- **Visor's shells** use the web app's routes unchanged, `/api/terminals/:id/{open,events,input,resize,close}`, with `VisorClient`'s cookie, `Origin` and paired CA. `:id` is a conversation key, `home` or a Code terminal.
- **Rex goes through Visor.** Rex listens only on a Unix socket, so the backend on the same Mac bridges it at `/api/rex` in the same SSE and POST shape. Shells and Rex share one transport (`VisorKit/Terminal/TerminalTransport.swift`).

## Building libghostty-vt

```sh
bun run ios:ghostty
```

- Every Mac that builds the app runs it once, or copies `ghostty-vt.xcframework` from a Mac that has. It builds at the commit `tooling/ios-ghostty.ts` pins into `apps/ios/GhosttyVT/`. It takes about three minutes and makes about 51 MB, so the framework is git-ignored.
- Needs Zig 0.17.1 (Homebrew's `zig`) and Xcode. Set `DEVELOPER_DIR` to Xcode when `xcode-select` points at the Command Line Tools.
- `apps/ios/GhosttyVT` wraps it as `TerminalCore`, which `bun run test:swift` tests. The Swift module is `GhosttyVt`.
- License: MIT, Mitchell Hashimoto and Ghostty contributors. The app's notices need it when it ships.

## Shell rules

- **Reset on reconnect.** Each connection's first `data` event replays the last 256 KB, so the terminal resets before writing it.
- **No replies during the replay.** A program's queries (device attributes, cursor reports) get answers written back through `/input`, but not while replaying, or old queries would type into the shell. Never answer for Rex, whose own emulator already does.
- **One POST at a time.** Keys typed meanwhile batch into the next, as `wireInput` does on the web.
- **Size follows the view.** `/open` and then `/resize` on every layout, rotation or font change.
- Each key is an HTTP request on a kept-alive connection. Visor has no WebSocket routes, so a WebSocket waits until typing feels slow.

## Rex rules

Rex documents its API at `/llms.txt` on its socket: a control WebSocket (`rex.control.v1`) and a data WebSocket (`rex.data.terminal.v1`) whose stream starts with a libghostty-vt snapshot. Checked against Rex 0.1.0-preview.19, API revision 14.

- **One Rex connection per viewer.** Each stream opens its own control and data connections and closes them with 1000. Rex refuses a second stream to one client.
- **The server strips Rex's messages.** It checks their nonce and sends `resize`, `theme` and `exit` as their own events, so a program's look-alike can't pass for one.
- **The snapshot is binary**, everything before the first `rex1` message, sent base64 in one event. Long scrollback runs to megabytes, so this stream's backlog limit is above the shells' 1 MB.
- **The phone takes the pane it shows.** `fit` claims the block with `session.own_block` at the phone's size; closing the stream gives it back at the Mac's size. If the Mac takes it back meanwhile, the phone scrolls sideways.
- **Pane and tab keys are the Rex app's actions**, so `POST /api/rex/sessions/:session/actions` runs them with Rex's server methods, and config actions go through `client.action`. `client.keymap` reads the owner's keys for the snippets panel.
- **Bun can't open `ws+unix://` to a path with a space**, and Rex's socket is in `Application Support`. The bridge links it from a folder only the backend can read.
- **Only the backend's Mac.** Rex hosts in `rex hosts` are SSH addresses a phone can't open. Other Macs come through their own Visor.
- **Tests use a fixture** Bun WebSocket server on a temporary socket. Nothing tests against a real Rex.
- **In the demo**, `bun run dev:demo` has its own home folder, so it finds no Rex unless `REX_SERVER` names the socket.

## On the phone

- **Pasting images into agent CLIs.** Claude Code turns a pasted image path into `[Image #1]` only when that paste arrives alone, so the composer's Send writes each photo path, then the text, as separate writes 150 ms apart (`TerminalSession.send(apart:)`). Those uploads belong to no conversation, so deleting a chat doesn't remove them.
- **New agent CLIs.** `GET /api/terminals/agents` lists the agent CLIs `which` finds on the owner's PATH, Pi first. They start at home or in a project, never in a folder the phone names. Once a Visor in the linked group has Rex, the + asks where the agent runs: a Visor shell, a new Rex session, or a new window in a session, on each machine with Rex. All three take the agent's line and folder from the same launcher. One that starts on another Visor switches the app there.
- **Agent status in the list.** A pane's row, and the tab row for the pane it opens, shows a spinner while its program works, a question mark when it waits on you, a red mark after an error and a check when it's done. A program with nothing to report shows nothing. Programs report to Rex with OSC 7501. The server calls each pane's `program_status` and sends one value. That's blocked when any record waits on you, and otherwise the state of the program's own record, the one without an id. Claude Code also reports a record per background task, and one like a dev server works for as long as it runs, so a task only counts when it's blocked. Rex states this app doesn't know read as idle. `GET /api/rex/events` sends `status` events while the list is open. It holds one Rex connection attached to every session and reads a pane again when Rex says its status changed, one read per pane at a time so a slow answer can't overwrite a newer one. The phone reads the list again each time that stream connects. A tab with several panes shows only the pane it opens, and its pane rows show the rest.
- **Long-press menus in the terminal list.** A session's row, over its tabs, opens, adds a window, renames, or closes it after saying how many windows go. A tab opens, renames, splits its shown pane, or closes. Home opens or ends its shell. Rex's server does each one, `session.destroy`, `set_label`, `close_window` and `set_window_label`, and the list reads Rex again after, even when one fails.
- **Drag to combine.** Hold a pane, or a tab with one pane, and drag it onto another tab of its session: it splits beside the pane that tab shows, on the side of the row it's dropped on, through `session.move_block`. The row shows that half and a label, such as Split right, before you let go. The list is cards in a scroll view because a List row's drop destination never hears a drag on iOS 27. Outside a List, SwiftUI doesn't hand an open long-press menu over to a drag, so a hold that moves at once drags and one held still opens the menu. A tab with more panes drags by its panes' rows, since Rex moves one pane at a time. Dropped on its session's row, a pane leaves its split for a tab of its own. Rex's server has no call for that (`pane.move_to_new_tab` is Rex.app's own), so the server opens a tab with a stand-in shell, moves the pane in beside it and closes the stand-in, undoing what it did when a step fails. A floating pane has no split to leave. The same moves are in a pane's or one-pane tab's long-press menu, Split with and Move to its own tab, and in their accessibility actions. Like the Jira board's drag, it has no UI test; the server's moves are tested against the Rex fixture.
- **Tabs.** Tapping a Rex terminal's title opens every pane as a card, tab by tab, with a page for each session. A card shows its pane's whole screen, its text sized to fit, as it was when the grid opened, from `GET /api/rex/blocks/:session/:block/screen`. Rex formats the scrollback along with the screen, so the server reads only the last 128 KB of that through `blob_read`, starting at the first whole line, and sends it with the pane's size. A stream would start with the whole scrollback, megabytes for a long agent session, and a second stream of the pane on screen would take the phone's size away from it. Tapping a card opens that tab.
- **Key bar and composer.** They show only while something has focus: the terminal's keyboard, the composer's field, the snippets panel or dictation. Swiping down the terminal puts away whichever keyboard is up, and a tap brings it back, to the composer while you're composing. The screen hides the composer rather than removing it, so a draft and its attachments wait for the next tap. Closing a sheet or picker over it focuses it again.
- **Key bar.** Keys sit in three capsules: pinned at the left end, scrolling, and pinned at the right end. Settings, Terminal moves keys between them. By default the composer, panes and snippets keys are pinned on the left, and the arrow key and the keyboard key on the right, where the arrow key's stick has room.
- **Arrow key.** A tap opens the floating pad. A hold, or a slide off the key, turns it into a stick that repeats the arrow it leans toward, as a hardware key repeats (`KeyRepeat`).
- **Selecting text.** A long press selects the word under your finger, dragging extends it, and letting go offers Copy. Handles at each end move it after that. A tap or a scroll clears it.
- **Photos and videos.** The terminal composer takes photos and videos from the camera or the library, uploads each to Visor and pastes its path.
- **Links.** `visor://terminal/<id>`, `visor://terminals` and `visor://rex/<session>/<block>`.
- **Reconnects** wait a second, double up to 30, and reset once a connection holds. A stream Visor refuses stops with Visor's message.

## Not yet

- **IME and marked text.** Typing goes through `UIKeyInput`, so composing keyboards like Japanese don't work. `UITextInput` is the fix.
- **Metal.** Core Text redraws the viewport on each change.
- **A conversation's terminal.** `visor://terminal/<key>` opens one, but nothing in a conversation links to it yet.
- **Rex direct over Tailscale.** It would skip Visor's sign-in and need the Tailscale app, so it waits for the owner to want it.
