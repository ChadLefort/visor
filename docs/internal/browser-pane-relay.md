# Browser pane relay

This page is about the web-based Mac app, which `bun run desktop:install` builds, and the Linux app. The Mac app a release ships has its own browser pane (`apps/macos/VisorMac/Browser`), without this relay or its setting.

A linked instance's chat open in this Mac's window can use this Mac's browser pane once the owner enables **Let linked instances use this Mac's browser pane** in Settings > Browser. See the user docs for [chats from linked instances](../../apps/site/src/content/docs/docs/settings/desktop.md#chats-from-linked-instances).

Built and verified with a two-backend fixture test, not yet run on real machines (see [Trying it](#trying-it)). Examples below call the chat's owner **Cake** and the machine showing the window **the Mac**.

## How it works

- **Relay page operations, never CDP.** Raw CDP exposes every target, cookie, storage store, and download. Instead, Cake sends a small set of operations over the link's signed `post` (like the browser extension relay), and the Mac's backend runs them locally. Cake never sees a CDP socket, debugger address, or cookie.
- **Three parties.** Cake's backend owns the chat and sends operations. Cake's web page inside the Mac's window creates `electrobun-webview` views. The Mac's backend finds those views over loopback CDP and executes the operations.
- **Route table as allowlist.** Any path outside `PANE_OPERATIONS` returns 404. Credential filling, the `screen` tool's device actions (`boot`, `swipe` and `press` with a `button`), picking, and popup frame messages are excluded.
- **Placement.** A chat stays on its pane's host while that window remains connected; otherwise it uses the most recently connected window. Cake's own desktop window takes precedence unless the chat already has a relayed pane.
- **Fallback.** When the host has no pane (`pane-missing`), Cake's tools fall back to Cake's configured Chrome.

## Security rules

- **Linked partitions.** Relayed panes use `persist:visor-linked-<origin hash>-<conversation hash>` (first 16 hex chars of SHA-256). Only the Mac's backend constructs these names, and this Mac's own page refuses ticket keys whose profile would collide with a linked partition.
- **Pane-check nonce.** Any page can forge a title marker. After matching a target by marker, the Mac's backend navigates it via `Page.navigate` to `<origin>/api/pane-check/<32 hex nonce>`. The desktop host catches native `will-navigate` and sends `{ nonce, view, partition }` via the `pane-seen` control action, and the backend accepts the target only if that report matches the expected partition within 3 s.
  - The nonce exists only in backend memory until navigation starts, so the first view the host sees it on is the target.
  - The check route returns 204 so nothing commits and the page never sees the URL. It mounts before `signedIn` in `api.ts` so auth redirects don't replace the marked page.
  - The host reports each nonce once using the partition recorded at `created`, never page-supplied data.
  - Past 256 burned nonces or 16 in-flight reports, the host pauses longer than the backend wait; a flood can only cause `PaneMissing`, never a false accept. Every failure ends as `PaneMissing`.
- **No loopback or local files.** Relayed panes allow only `http` and `https`, never `file:`, loopback, or `.localhost`, because loopback trusts this Mac's Visor. `webUrl` checks run before and after every operation; on the Mac they also resolve the name (`reachedHosts` in `local-address.ts`) and refuse one that reaches loopback. Chrome resolves again itself, so a name that rebinds in between still gets through.
- **No credential filling.** The `screen` tool's `fill_credential` and the `vault` tool's `fill_login` and `save_login` throw on Cake before sending any request.
- **Per-member isolation.** Owner keys combine the caller's key hash and conversation ID, so wire screen IDs resolve only that member's panes. This Mac's own page ignores `browser.partition` from a board.
- **Logging and trust.** Log with LogTape, never URL queries or page text. Cake bounds and schema-parses all replies, treats page text as untrusted tool output, and only calls current group members.

## Gotchas

- **Electrobun 2.0.6 doesn't identify which page created a view.** Visor now pins 2.0.8, which hasn't been checked for this. Every page sends the same `hostWebviewId`, with no pre-creation hook to block views or override partitions. The nonce check proves a target's partition, not its creator.
- **`Session` targets WebKit, not CEF.** On macOS, `Session.fromPartition(p).cookies` and `clearStorageData` hit WebKit's store, so `clearBrowser` leaves CEF sign-ins intact (unfixed).
- **First CEF view in a partition is dead.** On each launch, the first view in a saved partition never registers as a browser target. `views.ts` works around this.
- **Message size cap.** Link messages cap at `LINK_BODY_BYTES` (~1.4 MB). The Mac shrinks screenshots before sending and returns `refused` with `too-large` if an image still exceeds the limit.
- **Deadlines.** `findTarget` waits 15 s (longer than `extensionRequest`'s 12 s), so the relay uses its own sender. Calls wait 3 s past the operation deadline so the Mac's refusal reason can arrive.

## What to ask Electrobun for

None of these are filed upstream yet:

1. **Identify the creating page before view creation** and allow refusal. Pass `internalBridgeHandler`'s sender ID to `created` and `webviewTag*` handlers, and reject messages for views not owned by the sender.
2. **Map views to DevTools targets** via `view.devToolsTargetId()` or per-view `sendDevToolsMessage`, removing title/URL target hunting.
3. **Make `Session` reach CEF cookies and storage** for CEF partitions (bug report).
4. **Fix the dead first view in saved partitions** (bug report).

## Where the code is

Shared (`packages/shared/src`):

- [`browser-partition.ts`](../../packages/shared/src/browser/browser-partition.ts) for `LINKED_PARTITION` and `linkedPartitionName`

Mac side (`apps/app/src/server/browser/relay`):

- [`pane-relay.ts`](../../apps/app/src/server/browser/relay/pane-relay.ts) for `PANE_LINK_PATH`, `PANE_OPERATIONS`, schemas, limits, and deadlines
- [`pane-check.ts`](../../apps/app/src/server/browser/relay/pane-check.ts) for the check URL, timeout, and `PaneSeenSchema`, which the desktop host reads too
- [`pane-refusal.ts`](../../apps/app/src/server/browser/relay/pane-refusal.ts) for refusal codes, what the page ones say, and HTTP statuses
- [`host.ts`](../../apps/app/src/server/browser/relay/host.ts) (`createLentPanes`, single gate for all operations) and [`host-route.ts`](../../apps/app/src/server/browser/relay/host-route.ts) (keyed routes)
- [`check.ts`](../../apps/app/src/server/browser/relay/check.ts), [`check-route.ts`](../../apps/app/src/server/browser/relay/check-route.ts), [`page-operations.ts`](../../apps/app/src/server/browser/relay/page-operations.ts), and [`partition.ts`](../../apps/app/src/server/browser/relay/partition.ts)
- [`refusal.ts`](../../apps/app/src/server/browser/refusal.ts) (`BrowserRefusal` with wire code)

Cake side:

- [`link/member-call.ts`](../../apps/app/src/server/link/member-call.ts) and [`link/pane.ts`](../../apps/app/src/server/link/pane.ts) for signed member calls
- [`relay/client.ts`](../../apps/app/src/server/browser/relay/client.ts) for remote pane calls and [`panes.ts`](../../apps/app/src/server/browser/panes.ts) for local vs. relayed selection
- [`tools.ts`](../../apps/app/src/server/browser/tools.ts), [`relay/tools.ts`](../../apps/app/src/server/browser/relay/tools.ts), and [`relay/refusal-messages.ts`](../../apps/app/src/server/browser/relay/refusal-messages.ts)
- [`transport.ts`](../../packages/shared/src/streams/transport.ts) for dashboard stream window state (`'own'` or `{ paneHost }`)

Desktop host and page:

- [`pane-views.ts`](../../apps/app/src/desktop/pane-views.ts) records views and sends `pane-seen`; [`host.ts`](../../apps/app/src/desktop/host.ts) forwards `paneHost` and `paneSeen`.
- [`hooks.ts`](../../apps/app/src/web/browser/hooks.ts) reads host address from the bridge, [`views.ts`](../../apps/app/src/web/browser/views.ts) creates views, and [`PaneHost.tsx`](../../apps/app/src/web/browser/PaneHost.tsx) renders the badge in a relayed pane that says whose agent is using it. [`visibility.ts`](../../apps/app/src/web/browser/visibility.ts) names the **Open browser** button, and its `LEND_PANE` shows the toast when the setting is off.
- `apps/app/src/server/browser/relay/relay.test.ts` runs the two-backend e2e fixture test over fake `fetch`.

## Trying it

Rebuild and install the web-based Mac app with `bun run desktop:install` so the desktop host updates, and deploy the new backend build to both machines. Enable the setting on the Mac, switch its window to Cake, open a chat, and click **Open browser** (the globe).

## Known gaps

- Any page in the window can open a view in any partition with its own preload and read this Mac's pane sessions until Electrobun request 1 lands.
- `clear-browser` accepts the switching token for any `persist:visor-*` partition (`interaction-host.ts`), letting another instance clear this Mac's sign-ins.
- A page flooding forged events can temporarily hide relayed panes.
- A target with a forged marker receives one no-op check navigation before rejection.
- Element picking, popup frame messages, and favicons are disabled on relayed panes, and saved screenshots keep the shrunk image.
- Linked partition sign-ins clear only via sign-out inside the pane, not when Cake deletes the chat.
- Local programs on the Mac aren't in the threat model since they already have CDP access at `127.0.0.1:9433`.
