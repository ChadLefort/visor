# Browser pane relay (plan)

Status: proposed, not built. Today the browser pane works only for this computer's own Visor. A linked instance's chat, shown in the same desktop window, gets a toast saying so, and its backend doesn't count the window as a desktop app (`onAnotherInstance` in [`desktop-bridge.ts`](../../apps/app/src/web/shared/desktop-bridge.ts)).

This plan lets a linked instance's chat, open in this Mac's window, use this Mac's pane.

## Why it doesn't work now

The pane is a CEF view in the Mac app. The backend that owns a chat opens its tabs, and that chat's `screen_` tools drive them over CDP at `127.0.0.1:9433` ([`desktop.ts`](../../apps/app/src/server/browser/desktop.ts)). The backend accepts only loopback CDP addresses ([`cdp.ts`](../../apps/app/src/server/browser/cdp.ts)). For a Cake chat in the M3's window, the owning backend is Cake, and the CDP port is on the M3.

## Approach: relay tool calls, not CDP

Opening CDP to another machine, even through a filter, is the wrong layer. A CDP connection reaches every target and every browser context: `Network.getAllCookies`, `Storage.*`, `Target.createBrowserContext`, downloads and file choosers. A filter has to get all of that right forever.

The `screen_` tools already use a small set of page operations: open, list, navigate, snapshot, screenshot, click, type and press. The relay carries those operations, and the Mac's backend runs them against its own pane with the code it already has. Cake never sees a CDP socket.

1. **Cake's browser scope.** When a member hosts a chat's pane, `resolveBrowserScope` ([`scope.ts`](../../apps/app/src/server/browser/scope.ts)) returns a remote scope. Its operations go to the host over the link's `post` ([`trade.ts`](../../apps/app/src/server/link/trade.ts)), signed with the link key, as the browser extension's relay does ([`link/browser-extension.ts`](../../apps/app/src/server/link/browser-extension.ts)).
2. **The host.** The M3's window, showing Cake's page, tells Cake it can host this chat's pane, through Cake's dashboard stream as `desktop=1` does today, plus the host's member address. Cake accepts only a currently linked member, and keeps one host per chat with a lease the stream renews.
3. **The M3's backend.** A new link operation takes `{ instance, conversation, operation, input }`. It runs only on panes that instance's pages created, only when the owner has turned on **Let linked instances use this Mac's browser pane** (off by default), and only for operations on an allowlist. Each operation caps its result's size, as the extension's contracts do.

## Keeping instances apart

- **The host tags each pane with its origin.** The host process knows which page created each `electrobun-webview` and records that origin with the pane, so the M3's backend serves Cake only on panes Cake's page made. A page can't name another instance's pane by guessing its marker.
- **Sign-ins stay separate.** Each instance's panes use their own partitions, like `persist:visor-<instance>-<conversation>`, so a Cake chat never sees the M3's sign-ins or another instance's.
- **No credentials over the relay.** `screen_fill_credential` and `screen_fill_login` stay local-only. The vault and the loopback check in [`page.ts`](../../apps/app/src/server/browser/page.ts) don't change.
- **Device tools stay local.** `screen_boot`, `screen_swipe` and the simulators and emulators aren't part of this.

## What the owner sees

- The setting in Settings, Desktop, off by default.
- A chip on the pane while another instance drives it, like the extension's control chip.
- When the chat isn't open in the window, the agent hears the pane is missing and falls back to the instance's configured Chrome, as it does today.

## Open questions

- Two windows showing the same chat: does the newest host take over, or the first keep it?
- Whether Electrobun's host can tag panes by their creator's origin as it stands, or needs a change upstream.
- Picking an element (`pickInBrowser`) goes through the window's own page, so it may not need the relay at all.

## Steps

1. Tag panes by origin and partition them by instance in the desktop host. Test that a page can't reach another origin's pane.
2. Add the link operation with its allowlist and limits on the host side, behind the setting. Contract tests run against both sides, like `broker.test.ts` does for the extension.
3. Add the remote scope to `resolveBrowserScope` and the host lease to the dashboard stream.
4. Add the chip, the setting and the docs. Then replace the "works only on this computer" toast with the real pane when the setting is on.
5. Test it end to end with two fixture backends linked in one test, never live instances.
