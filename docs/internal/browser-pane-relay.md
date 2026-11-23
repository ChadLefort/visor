# Browser pane relay

A linked instance's chat, open in this Mac's window, can use this Mac's browser pane once the owner turns on **Let linked instances use this Mac's browser pane** in Settings, Browser. Owners' docs: [chats from linked instances](../../apps/site/src/content/docs/docs/settings/desktop.md#chats-from-linked-instances).

Status: built and covered by a two-backend fixture test, not yet tried on real machines. See [Trying it](#trying-it).

The examples call the instance that owns the chat Cake, and the computer whose window shows it the Mac.

## How it works

- **Relay page operations, never CDP.** A CDP connection reaches every target and context (cookies, storage, new contexts, downloads), and a filter would have to get all of that right forever. Cake sends a short list of operations over the link's signed `post`, as the browser extension's relay does, and the Mac's backend runs them on its own pane. Cake never sees a CDP socket, a debugger address or a cookie.
- **Three parties.** Cake's backend owns the chat and sends operations. Cake's page, in the Mac's window, makes the `electrobun-webview` views. The Mac's backend finds those views over loopback CDP and runs the operations.
- **The route table is the allowlist.** A path not in `PANE_OPERATIONS` is a 404. There's no operation for credential filling, `screen_boot`, `screen_swipe`, `screen_press`, picking or popup frame messages.
- **Placement.** A chat keeps the host its pane is on while that host's window stays connected; with no pane it uses the window that connected last. When Cake has its own desktop window, its own pane wins, unless the chat already has a relayed pane.
- **Fallback.** With no pane on the host (`pane-missing`), Cake's tools fall back to its configured Chrome.

## Security rules

- **Linked partitions.** A relayed pane's partition is `persist:visor-linked-<origin hash>-<conversation hash>`, each hash the first 16 hex of a SHA-256. Only the Mac's backend builds these names. This Mac's own page makes no view for a ticket key whose own profile would pass for a linked one.
- **The pane-check nonce.** A title marker alone can be forged by any site in a pane. So after finding a target by its marker, the Mac's backend sends `Page.navigate` to `<its origin>/api/pane-check/<32 hex nonce>` on that target. The desktop host hears the native `will-navigate` for the view that tried it and reports `{ nonce, view, partition }` with the control action `pane-seen`. The backend takes the target only if that report arrives within 3 seconds with exactly the expected partition.
  - Until Chrome starts the navigation, the nonce exists only in the backend's memory, so the first view the host hears it from is the target's.
  - The check route answers 204, so nothing commits and the page never sees the address.
  - The host reports a nonce once, for the first view, and the partition is the host's own record from `created`, never something a page said.
  - Past 256 burned nonces or 16 reports in flight, the host goes quiet for longer than the backend waits. A flood can make panes go missing, never get one accepted.
  - Every failure refuses and ends as `PaneMissing`.
  - The check route mounts before `signedIn` in `api.ts`, since a refusal page there would replace the marked start page.
- **No loopback, no files.** A relayed pane opens only `http` and `https`, never `file:`, loopback or `.localhost`. On the Mac those are the Mac's files and its own Visor, which trusts loopback. The `webUrl` check runs before and after every operation.
- **Credential tools refuse on linked panes.** `screen_fill_credential` and `screen_fill_login` throw before any call leaves Cake. Visor never fills credentials on another computer.
- **Each member sees only its own panes.** The owner key comes from the caller's key hash plus the conversation, so a screen id from the wire only looks up that member's pages. This computer's own page ignores a board's `browser.partition`.
- **Log with LogTape, never an address's query or a page's text.**
- **Cake trusts the Mac no more than before.** Replies are size bounded and schema parsed, page text stays untrusted tool output, and a host is only ever a current member.

## Gotchas

- **Electrobun 2.0.6 can't say which page made a view.** Every page sends the same `hostWebviewId`, there's no hook before a view is made, and the host can't refuse a view or change its partition. The check proves "this target was made with this partition", not who made it.
- **`Session` reaches WebKit, not CEF.** On macOS `Session.fromPartition(p).cookies` and `clearStorageData` act on WebKit's store, so `clearBrowser` leaves a pane's sign-ins in place. Separate bug, not fixed.
- **A partition's first view is dead.** Each run, the first CEF view in a saved partition never becomes a browser target. `views.ts` works around it.
- **Sizes.** A link message is capped at `LINK_BODY_BYTES` (about 1.4 MB). The Mac shrinks screenshots before sending, and `refused` with `too-large` is left for images that still won't fit.
- **Deadlines.** `findTarget` waits 15 seconds, past `extensionRequest`'s 12, so the relay has its own sender. A pane call waits 3 seconds past its operation's deadline, so the Mac's reason arrives.

## What to ask Electrobun for

Nothing has been filed.

1. **Tell the host who asked for a view, before it is made**, and let it refuse. The smallest change: pass the sender id `internalBridgeHandler` already has to `created` and the `webviewTag*` handlers, and refuse messages about views that aren't the sender's.
2. **Tie a view to its DevTools target**, with `view.devToolsTargetId()` or a per-view `sendDevToolsMessage`. Today an app has to find its views by title or address, which the page controls.
3. **`Session` should reach CEF's cookies and storage** when CEF views use the partition. Bug report.
4. **The first view in a partition gets no browser.** Bug report.

## Where the code is

Shared, in `packages/shared/src`:

- [`browser-pane-relay.ts`](../../packages/shared/src/browser-pane-relay.ts): `PANE_LINK_PATH` and `PANE_OPERATIONS`, each operation's schemas, limits and deadline.
- [`browser-partition.ts`](../../packages/shared/src/browser-partition.ts): `LINKED_PARTITION` and `linkedPartitionName`.
- [`browser-pane-check.ts`](../../packages/shared/src/browser-pane-check.ts): the check address, its wait and `PaneSeenSchema`.
- [`browser-pane-refusal.ts`](../../packages/shared/src/browser-pane-refusal.ts): refusal codes and their statuses.

The Mac's side, in `apps/app/src/server/browser/relay`:

- [`host.ts`](../../apps/app/src/server/browser/relay/host.ts): `createLentPanes`, the one gate every operation goes through.
- [`host-route.ts`](../../apps/app/src/server/browser/relay/host-route.ts): one keyed route per operation.
- [`check.ts`](../../apps/app/src/server/browser/relay/check.ts), [`check-route.ts`](../../apps/app/src/server/browser/relay/check-route.ts), [`page-operations.ts`](../../apps/app/src/server/browser/relay/page-operations.ts) and [`partition.ts`](../../apps/app/src/server/browser/relay/partition.ts).
- [`refusal.ts`](../../apps/app/src/server/browser/refusal.ts): `BrowserRefusal`, which carries its wire code.

Cake's side:

- [`link/member-call.ts`](../../apps/app/src/server/link/member-call.ts) and [`link/pane.ts`](../../apps/app/src/server/link/pane.ts): the signed call to a member.
- [`relay/client.ts`](../../apps/app/src/server/browser/relay/client.ts): the panes on linked computers.
- [`panes.ts`](../../apps/app/src/server/browser/panes.ts): the one place that decides whether a chat's pane is local or on a linked computer.
- [`tools.ts`](../../apps/app/src/server/browser/tools.ts) and [`relay/tools.ts`](../../apps/app/src/server/browser/relay/tools.ts): each screen tool's relayed step.
- [`relay/refusal-messages.ts`](../../apps/app/src/server/browser/relay/refusal-messages.ts): what the agent and the owner hear for each refusal.
- [`transport.ts`](../../packages/shared/src/transport.ts): the dashboard stream's window, `'own'` or `{ paneHost }`.

The desktop host: [`pane-views.ts`](../../apps/app/src/desktop/pane-views.ts) records views and reports checks, and [`host.ts`](../../apps/app/src/desktop/host.ts) passes `paneHost` and `paneSeen` through.

The page: [`hooks.ts`](../../apps/app/src/web/browser/hooks.ts) asks the bridge for the host's address, [`views.ts`](../../apps/app/src/web/browser/views.ts) decides which views to make, [`PaneHost.tsx`](../../apps/app/src/web/browser/PaneHost.tsx) is the toolbar's globe, and `LEND_PANE` in [`visibility.ts`](../../apps/app/src/web/browser/visibility.ts) is the toast when this computer doesn't lend its pane.

The end-to-end test is `apps/app/src/server/browser/relay/relay.test.ts`, two fixture backends linked through a fake `fetch`.

## Trying it

Rebuild and install the Mac app on the Mac whose window is used, since the host's code ships in the app. Both backends need the new build: each holds one end of the contract, and Cake serves the page. Turn the setting on in the Mac's Settings, switch the window to Cake, open a chat and press the globe.

## Known gaps

- A public name that resolves to loopback passes the address check. Checking the resolved address needs CDP's network events or a resolver.
- Any page in the window can make a view in any partition with its own preload, so a linked instance's page can already read what this Mac's panes are signed in to. Closing it needs Electrobun request 1.
- `clear-browser` accepts the switching token for any `persist:visor-*` partition (`interaction-host.ts`), so another instance's page can clear this Mac's sign-ins.
- A page that floods the host with forged events can make relayed panes go missing for a while.
- A target with a forged marker gets one navigation attempt, which changes nothing, before it's refused.
- Picking, popup frame messages and favicons are off for a relayed pane.
- A saved screenshot from a relayed pane is the shrunk image.
- Linked partitions' sign-ins are cleared only by the pane's own sign-out, never when the chat is deleted on Cake.
- A program on this Mac is outside what this guards, since it can already reach CDP at `127.0.0.1:9433`.
