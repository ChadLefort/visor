# Browser pane relay

Status: built, not yet tried on real machines. Every slice is in, and slice 8's test drives the whole path with two fixture backends. A later refactor moved the code into the modules [Where the code is](#where-the-code-is) lists, and the slices below name the code as it is now. A linked instance's chat, open in this Mac's window, can use this Mac's pane once the owner turns on **Let linked instances use this Mac's browser pane** in Settings, Browser. What owners see is in [the desktop app's docs](../../apps/site/src/content/docs/docs/settings/desktop.md#chats-from-linked-instances). Next is [Trying it](#trying-it) on the Mac and Cake.

A linked instance's chat, open in this Mac's window, can use this Mac's pane. This file began as the plan agents built that from, slice by slice, and the slices stay as the record of what was decided. The examples call the instance that owns the chat Cake and the computer whose window shows it the Mac.

## Why it doesn't work now

The pane is a CEF view in the Mac app. The backend that owns a chat opens its tabs, and that chat's `screen_` tools drive them over CDP at `127.0.0.1:9433` ([`desktop.ts`](../../apps/app/src/server/browser/desktop.ts)). The backend accepts only loopback CDP addresses ([`cdp.ts`](../../apps/app/src/server/browser/cdp.ts)). For a Cake chat in the Mac's window, the owning backend is Cake, and the CDP port is on the Mac.

## Approach: relay page operations, not CDP

Opening CDP to another machine, even through a filter, is the wrong layer. A CDP connection reaches every target and every browser context: `Network.getAllCookies`, `Storage.*`, `Target.createBrowserContext`, downloads and file choosers. A filter has to get all of that right forever.

The relay carries a short list of operations over the link's signed `post` ([`trade.ts`](../../apps/app/src/server/link/trade.ts)), as the browser extension's relay does ([`link/browser-extension.ts`](../../apps/app/src/server/link/browser-extension.ts), [`browser-extension-linked.ts`](../../packages/shared/src/browser-extension-linked.ts)). The Mac's backend runs them on its own pane with the code it already has. Cake never sees a CDP socket, a target's debugger address or a cookie.

Three parties take part:

- **Cake's backend** owns the chat. Its `screen_` tools and its pane routes send operations to the Mac instead of to a local registry.
- **Cake's page**, in the Mac's window, draws the pane: it makes the `electrobun-webview` views, as this computer's own page does today ([`views.ts`](../../apps/app/src/web/browser/views.ts)).
- **The Mac's backend** finds those views over loopback CDP and runs the operations. The Mac's desktop host tells it which view a target is and what partition that view was made with.

## What the code says, and what was decided

### How a pane is bound to its instance

This was the main open question. The first answer was a cookie the host writes and the backend reads over CDP. It failed on the real app (slice 0): the host's cookies go to WebKit's store, not the pane's. The answer now needs no cookie and no Electrobun change. The backend asks the target itself to try a one-time address, and the host says which view tried it. One native behaviour has to be proven on the real app first (slice 0b).

What Electrobun 2.0.6 gives, read from the devkit Hutch projects into `apps/app/.hutch/devkit/api` (the npm package is only a bootstrap, so there is nothing under `node_modules` to read or patch):

- The window has one main view, and `load()` in [`electrobun-host.ts`](../../apps/app/desktop/electrobun-host.ts) navigates it between instances. Every page, this Mac's and Cake's, sends `webviewTagInit` with the same `hostWebviewId`, which the page supplies itself (`preload/webviewTag.ts`). `internalBridgeHandler` in `sdks/main/proc/native.ts` is handed the sending view's native id and never compares it with the message.
- There is no hook before a view is made. `BrowserView.on('created', handler)` (`sdks/main/core/BrowserView.ts`) runs in the host process right after `new BrowserView`, before the tag's request is answered. It hands over the view itself: its `id`, its `partition`, and `on(...)` for that view's own events. The host can't refuse the view or change its partition, and views are never removed ([`views.ts`](../../apps/app/src/web/browser/views.ts) says why).
- A view's events reach the host in two ways. Electrobun's native side sends some itself, with the view's native id. `will-navigate` is one: its name is among the dylib's strings, and no preload sends it. A page can also post any event name and any detail for its own view through `__electrobunEventBridge`, sandboxed or not. `parseWebviewEventBridgeMessage` (`sdks/main/proc/eventBridge.ts`) checks only that the id is the sender's. So an event is sure about which view it concerns, and about nothing else.
- `webviewEventHandler` in `sdks/main/proc/native.ts` hands a tag view's event to the page that holds the tag and, in the same turn, runs the host's own listeners. That page can only act on it later, through the bridge, which the host handles after.
- Nothing orders a bridge message against the main view's navigation events, and the main page can post `did-commit-navigation` for its own view. So "the origin the main view had committed" can be raced and forged. The host can't know which page made a tag.
- `Session.fromPartition(partition).cookies` writes WebKit's store for that name, not the CEF pane's (slice 0). Over CDP each partition is its own browser context, but nothing there names the partition or the view.
- The backend finds a pane by the title its start page carries, `visor:<tab id>` ([`start-page.ts`](../../apps/app/src/web/browser/start-page.ts), `findTarget` in `desktop.ts`). The page that made the view writes that title, and any site shown in any pane can set its own title. `/json` lists no partition.
- The host reaches the backend over the control socket ([`control.ts`](../../apps/app/src/server/local-backend/control.ts)), one authenticated POST per call. The backend never calls the host.

A title alone can be forged by a site in one of this Mac's own panes that is told the marker. The binding has three parts:

1. **A namespace per instance.** A relayed pane's partition is `persist:visor-linked-<origin hash>-<conversation hash>`. Each hash is the first 16 hex characters of a SHA-256, of the instance's origin and of the conversation id. Only the Mac's backend builds these names. This Mac's own partitions are `persist:visor-<ticket key>`, `persist:visor-_general` and `persist:visor-_project-<hash>` ([`profiles.ts`](../../apps/app/src/web/browser/profiles.ts)). A ticket key could be `linked-...`, so this computer's own page makes no view for a key whose own profile would pass for a linked one.
2. **The host knows every view.** On `created` it records the view's id and the partition it was made with, and listens for that view's `will-navigate`. It listens on the main view too. When any view tries an address of the form `<this Mac's origin>/api/pane-check/<32 hex>`, the host tells the backend `{ nonce, view, partition }` with the control action `pane-seen`. It reports a nonce once, for the first view that showed it.
3. **The backend asks the target itself.** After finding a target by its marker, the Mac's backend makes a nonce of 16 random bytes, starts waiting for it, and sends `Page.navigate` to the check address on that target's own CDP connection. It takes the target only when the host reports that nonce within 3 seconds, with exactly the partition it expects for that member and conversation. The check address answers 204 to anyone, so nothing commits and the marked start page stays. The answer is remembered per target id, since a view never changes partition.

The marker stays what it is today, a random UUID, but for a relayed pane the Mac's backend makes it and sends it to Cake only in a signed reply.

Why it holds:

- Until Chrome starts that navigation, the nonce is only in the backend's memory. The first place it appears outside is the native `will-navigate` of the view the target is. So the first view the host hears it from is the target's view.
- The page in the target never sees the address. A page can read a navigation's address only once it commits, and a 204 never commits.
- The page that holds the tags does see the event, after the host. It can try the same address in another view, or post a forged event. Both come later, and the host reports only the first.
- A page can forge events only for its own view, and can't guess a nonce.
- The partition in a report is the host's own record of how the view was made, not something a page said.
- Every failure refuses. No report in time (an older app, a target that isn't an Electrobun view, a navigation that never started), a report with another partition, and a host that has gone quiet (slice 3) all end as "not found", so `PaneMissing`.

What this proves and what it doesn't. It proves "this CDP target is the view that was made with exactly this partition", per view, on this run of the app. That keeps Cake's backend out of this Mac's own panes, and out of other instances' and other chats' panes, whatever a title says. It does not prove which page made the view. Electrobun 2.0.6 can't tell the host that. So a view that another page in the window made in Cake's partition would pass. That is the first gap below, and it gives that page nothing it doesn't already have. Closing it needs the first request under "What to ask Electrobun for".

Two more things to know. A target carrying a forged marker gets one navigation attempt, which changes nothing, before it is refused. And a program running on this Mac is outside what this guards, as it can already reach CDP at `127.0.0.1:9433`.

Two gaps exist today and this plan leaves them alone, since they concern what a linked instance's page may do in the window, not what its backend may do over the link:

- Any page in the window can make a view in any partition, with a preload of its choosing, so a linked instance's page can already read what this Mac's panes are signed in to. Closing that needs a veto before creation, which is the first request under "What to ask Electrobun for".
- `clear-browser` accepts the switching token for any `persist:visor-*` partition ([`interaction-host.ts`](../../apps/app/src/desktop/interaction-host.ts)), so another instance's page can clear this Mac's sign-ins.

### What to ask Electrobun for

None of this is needed to build the plan if slice 0b holds. Request 1 is worth sending either way. Request 2 is the next step if slice 0b fails. Nothing has been filed.

1. **Tell the host who asked for a view, before it is made.** `internalBridgeHandler` in `sdks/main/proc/native.ts` is handed the sending view's native id and drops it. `webviewTagInit` then trusts the `hostWebviewId` the page sent, and every other `webviewTag*` message acts on whatever view id the page names. Ask for a hook that runs before a tag's view is made, gets the request and the sender (its native id, and its committed address read natively at that moment), and can refuse. For example `BrowserView.on('will-create', ({ params, senderId, senderUrl }) => boolean)`. Why: a window that shows more than one origin can't keep one origin's page from making a view in another's partition with its own preload, or from driving another page's views by id. The smallest change: pass the sender id that is already there to `created` and to the `webviewTag*` handlers, and refuse a message about a view that isn't the sender's.
2. **Tie a view to its DevTools target.** With `remote-debugging-port` on, nothing links a `BrowserView` to its entry at `/json`. Ask for `view.devToolsTargetId()`, or a per-view `view.sendDevToolsMessage(method, params)` over CEF's `CefBrowserHost::ExecuteDevToolsMethod`. Why: an app that drives its own views over CDP has to find them by title or address, and the page controls both. `nm` on `libNativeWrapper.dylib` shows no export that returns a target id. Its strings ("Remote DevTools: no targets", `RemoteDevToolsWindowDelegate.target_id`) suggest Electrobun's own remote DevTools picks from the same list.
3. **`Session` and CEF on macOS.** `Session.fromPartition(p).cookies` acts on WebKit's data store for the name (`createDataStoreForPartition` and `setCookie:completionHandler:` are in the dylib) even when the partition's views are CEF ones. Their store is the request context from `getOrCreateRequestContextForPartition`. `clearStorageData` probably does the same; slice 0b checks. Ask for both to reach CEF's cookies and storage when CEF views use the partition. This is a bug report.
4. **The first view in a partition gets no browser.** Each run, the first CEF view made in a saved partition never becomes a browser ([`views.ts`](../../apps/app/src/web/browser/views.ts) works around it, and slice 0 saw it as a missing target). Also a bug report.

### The other open questions

- **Two windows showing the same chat.** A chat keeps the host its pane is on while that host's window stays connected. A chat with no pane uses the window that connected last.
- **Cake has a desktop window of its own.** Its own pane wins, as today. A relayed host is used only when Cake has no window, or the chat already has a relayed pane.
- **Picking an element.** `pickInBrowser` uses the pane's CDP address ([`pick.ts`](../../apps/app/src/server/browser/pick.ts)), so it would need operations of its own. It is off for a relayed pane in this plan, with a message that says so. Popup frame messages (`frameMessage`) and tab favicons are off too. Popups still open as tabs.
- **`screen_press`** is for devices only ([`device-tools.ts`](../../apps/app/src/server/browser/device-tools.ts)), so it is not relayed. The relayed tools are `screen_list`, `screen_open`, `screen_navigate`, `screen_snapshot`, `screen_screenshot`, `screen_click` and `screen_type`.
- **How Cake's page learns the Mac's address.** `visorDesktop.instances[0].url` is the Mac's loopback origin, not its address in the link. The host asks its backend over the control socket ([`control.ts`](../../apps/app/src/server/local-backend/control.ts)) and gives the answer to the page through the bridge (slice 3).
- **Local addresses.** Over the relay a pane opens only `http` and `https`, never `file:`, and never a loopback or `.localhost` address: on the Mac those are the Mac's files and the Mac's own Visor, which trusts loopback. The existing `webUrl` check runs before and after every operation, so a page that takes itself to loopback can no longer be read or clicked. A public name that resolves to loopback gets through the name check; this is listed under Known gaps.
- **Sizes and time.** A link message is held to `LINK_BODY_BYTES`, about 1.4 MB. A snapshot is at most 400 lines and fits. A screenshot is shrunk on the Mac to what the model takes before it is sent. `findTarget` waits 15 seconds, more than `extensionRequest`'s 12, so the relay has its own sender with its own deadlines.

## Where the code is

Shared by both backends, the desktop host and the page, in `packages/shared/src`:

- [`browser-pane-relay.ts`](../../packages/shared/src/browser-pane-relay.ts): `PANE_LINK_PATH` and `PANE_OPERATIONS`, the table below. Each entry names its kind, `pane` for one that shows or changes the chat's pane and `page` for a screen tool's step, with its suffix, schemas, limits and deadline.
- [`browser-partition.ts`](../../packages/shared/src/browser-partition.ts): `BrowserPartitionSchema`, `LINKED_PARTITION`, `LinkedPartitionSchema` and `linkedPartitionName`.
- [`browser-pane-check.ts`](../../packages/shared/src/browser-pane-check.ts): `PANE_CHECK_PATH`, `PANE_CHECK_WAIT_MS`, `PaneSeenSchema`, and the helpers that build and read a check address: `paneCheckUrl`, `paneCheckNonce` for the desktop host and `paneCheckPathNonce` for the check route.
- [`browser-pane-refusal.ts`](../../packages/shared/src/browser-pane-refusal.ts): `PaneRefusalSchema` and `PANE_REFUSAL_STATUS`, the status each code answers with.

The Mac's side, in `apps/app/src/server/browser/relay`:

- [`host.ts`](../../apps/app/src/server/browser/relay/host.ts): `createLentPanes({ endpoint, origin, readSettings, link })`. Every call goes through `serve(operation, caller, input, signal)`. It drops the panes of members who left the link, answers `off` while the setting is off, runs the operation under its deadline and answers `{ reply }` or `{ refusal }`. `address()` is where this instance is in the link while it lends its pane, and `seen` takes the host's reports.
- [`host-route.ts`](../../apps/app/src/server/browser/relay/host-route.ts): `createPaneLinkedRoutes(lent, link)` makes one route per `PANE_OPERATIONS` entry and checks the caller once, with `link.keyedCaller`.
- [`check.ts`](../../apps/app/src/server/browser/relay/check.ts) with `createPaneChecks`, [`check-route.ts`](../../apps/app/src/server/browser/relay/check-route.ts), [`page-operations.ts`](../../apps/app/src/server/browser/relay/page-operations.ts) and [`partition.ts`](../../apps/app/src/server/browser/relay/partition.ts).
- Errors carry their wire code. `BrowserRefusal` in [`refusal.ts`](../../apps/app/src/server/browser/refusal.ts) holds a `refusal`, and `PaneMissing` and `Refused` extend it. The host sends that code. It sends `ResponseTooLarge` as `refused` with `too-large`, and anything else as `failed`.

Cake's side:

- [`link/member-call.ts`](../../apps/app/src/server/link/member-call.ts): `memberCall`, the signed call to a member that `paneRequest` in [`link/pane.ts`](../../apps/app/src/server/link/pane.ts) and `extensionRequest` share. A pane call waits 3 seconds past its operation's deadline, so the Mac's answer about why it stopped arrives.
- [`relay/client.ts`](../../apps/app/src/server/browser/relay/client.ts): `createRelayedPanes({ link })`, the panes on linked computers. `forChat(conversation, host)` gives a tool the chat's `PaneRelay`, with `host`, `open` and `run(operation, input, signal)`.
- [`panes.ts`](../../apps/app/src/server/browser/panes.ts): `createChatPanes(own, linked)`, the one place that decides whether a chat's pane is in this instance's window or on a linked computer. `place`, `get`, `open`, `changeTab`, `stop`, `refresh` and `connect` serve the scope, the globe's actions, the board and the stream.
- [`tools.ts`](../../apps/app/src/server/browser/tools.ts): each screen tool branches on the scope's `relay` itself and calls its step in [`relay/tools.ts`](../../apps/app/src/server/browser/relay/tools.ts).
- [`relay/refusal-messages.ts`](../../apps/app/src/server/browser/relay/refusal-messages.ts): `agentMessage` is what the agent hears for each refusal, and `ownerMessage` what the owner hears.
- The dashboard stream's window: `dashboardEventsPath(window)` and `DashboardEventsQuerySchema` in [`transport.ts`](../../packages/shared/src/transport.ts). A window is `'own'` or `{ paneHost }`. A `paneHost` that isn't a URL of at most 2048 characters names no window at all.

The desktop host: [`pane-views.ts`](../../apps/app/src/desktop/pane-views.ts) holds `createPaneViews` and `PANE_SEEN_KEEP_MS`. [`host.ts`](../../apps/app/src/desktop/host.ts) passes the window's `paneHost` and `paneSeen` calls through to the application once the backend has it.

The page: `useDesktopBrowser` in [`hooks.ts`](../../apps/app/src/web/browser/hooks.ts) asks the bridge's `paneHost` once a page, and `desktopBrowserSupport(elsewhere, paneHost)` in [`views.ts`](../../apps/app/src/web/browser/views.ts) decides from it. [`PaneHost.tsx`](../../apps/app/src/web/browser/PaneHost.tsx) is the globe icon in the pane's toolbar, whose tooltip says whose agent uses the pane. `LEND_PANE` in [`visibility.ts`](../../apps/app/src/web/browser/visibility.ts) is the globe's toast while this computer doesn't lend its pane. Its **Open Settings** goes home through `switchHome` in [`useInstances.ts`](../../apps/app/src/web/instances/useInstances.ts), to the switch. [`this-computer.ts`](../../apps/app/src/web/browser/this-computer.ts) names this computer.

What changed in behaviour during the refactor, each approved by the owner:

- Popup messages in a linked pane get a refusal instead of vanishing.
- A refresh that hears a pane is `off` or `pane-missing` drops it from the board.
- Both sides turn down an address on the pane's computer in the same words.
- The server's `off` wording says "this computer's pane", since it can't tell the pane is on a Mac.
- Cake holds a JPEG from the other computer to the PNG's size bound before decoding it.
- A chat whose pane is on another computer no longer gets an empty view at home.

## The wire

Every schema, path and limit is in the four shared modules above, in the shape of `EXTENSION_LINK_OPERATIONS`. Both backends parse with them. Paths sit under `PANE_LINK_PATH = '/api/link/pane'`, beside the other `LINK_*_PATH` constants' prefix in [`link.ts`](../../packages/shared/src/link.ts).

Shared pieces:

```ts
const Conversation = z.string().check(z.regex(/^[A-Za-z0-9_-]{1,100}$/));
const Screen = z.string().check(z.regex(/^[A-Za-z0-9_-]{1,200}$/));
const Node = z.string().check(z.regex(/^e[0-9]{1,18}$/));
const WebAddress = z.string().check(z.minLength(1), z.maxLength(8192));
const Tab = z.object({ id: z.string(), url: z.string(), title: z.string() });
const PaneBrowser = z.object({
  id: z.string(),
  url: z.string(),
  tabs: z.array(Tab),
  active: z.string(),
  partition: BrowserPartitionSchema,
});
```

| Operation  | Path suffix   | Request                                                           | Reply                                                       | Request limit | Reply limit | Deadline |
| ---------- | ------------- | ----------------------------------------------------------------- | ----------------------------------------------------------- | ------------- | ----------- | -------- |
| open       | `/open`       | `{ conversation, url?: WebAddress }`                              | `{ browser: PaneBrowser, screen?: Screen }`                 | 16 KiB        | 64 KiB      | 25 s     |
| state      | `/state`      | `{ conversations: Conversation[] }`, at most 50                   | `{ browsers: Record<Conversation, PaneBrowser> }`           | 8 KiB         | 256 KiB     | 5 s      |
| tab        | `/tab`        | `{ conversation, action: 'add' or 'select' or 'close', tab }`     | `{ browser: PaneBrowser or null }`                          | 1 KiB         | 64 KiB      | 20 s     |
| close      | `/close`      | `{ conversation }`                                                | `{}`                                                        | 1 KiB         | 256 B       | 5 s      |
| list       | `/list`       | `{ conversation }`                                                | `{ pages: { screen: Screen, url: string }[] }`, at most 200 | 1 KiB         | 256 KiB     | 10 s     |
| navigate   | `/navigate`   | `{ conversation, screen, url: WebAddress }`                       | `{ text }`                                                  | 16 KiB        | 4 KiB       | 30 s     |
| snapshot   | `/snapshot`   | `{ conversation, screen, interactive?, within?: Node, changes? }` | `{ text }`, at most 512 KiB                                 | 1 KiB         | 600 KiB     | 30 s     |
| screenshot | `/screenshot` | `{ conversation, screen }`                                        | `{ image: base64, mimeType, width, height }`, shrunk        | 1 KiB         | 1.3 MB      | 30 s     |
| click      | `/click`      | `{ conversation, screen, node: Node }`                            | `{ text }`                                                  | 1 KiB         | 4 KiB       | 30 s     |
| type       | `/type`       | `{ conversation, screen, node: Node, text }`, text at most 4096   | `{ text }`                                                  | 8 KiB         | 4 KiB       | 30 s     |

There is no operation for `screen_fill_credential`, `screen_fill_login`, `screen_boot`, `screen_swipe`, `screen_press`, picking or frame messages. The route table is the allowlist: a path not in it is a 404.

Refusals are one shape, `{ code }` with nothing from a page in it:

| Code           | Status | Meaning                                                                                                                                                                     | What Cake does                                                      |
| -------------- | ------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------- |
| `off`          | 403    | The Mac's setting is off                                                                                                                                                    | Tells the agent and the owner to turn it on in the Mac's Settings   |
| `pane-missing` | 409    | No view with the marker appeared, or the view failed the binding check                                                                                                      | Throws `PaneMissing`, so `scope.ts` falls back to configured Chrome |
| `not-found`    | 404    | That screen or tab isn't this conversation's                                                                                                                                | Tells the agent to list screens again                               |
| `refused`      | 422    | The page or the address policy refused, with `reason`, one of `REFUSALS`' keys in [`page.ts`](../../apps/app/src/server/browser/page.ts) or `address`, `stale`, `too-large` | Says it in Visor's words, picked by the reason                      |
| `failed`       | 502    | Anything else                                                                                                                                                               | A plain failure message                                             |

A screenshot's `mimeType` is `image/png`, or `image/jpeg` when the shrinker could fit the page only as a JPEG; Cake shows and saves the image as that type. The Mac shrinks it to the link's limit, so `refused` with `too-large` is left for a page whose image won't fit even then, or whose capture is past Chrome's. `screen_screenshot`'s `path` isn't sent. Cake saves what it received, the shrunk image, and the tool's result says the saved file is the shown size when the pane is on another computer.

## Slices

Order: 0b first, since it can stop the plan. Then 1. Then 2, 3 and 4 side by side: they touch different files. Then 5 and 6 side by side: 5 after 1, 2 and 3, and 6 after 1 and 2. Then 7, then 8. Slice 9 is last. Each slice ends with `bun run check` and `bun run test:affected` from the repository root, and one commit.

| Slice                              | Needs   | Touches                                                                                                                              |
| ---------------------------------- | ------- | ------------------------------------------------------------------------------------------------------------------------------------ |
| 0 Prove the mark on the real app   | nothing | done: blocked, kept as history                                                                                                       |
| 0b Prove the check on the real app | nothing | nothing kept                                                                                                                         |
| 1 Contract and setting             | 0b      | `packages/shared`                                                                                                                    |
| 2 Page calls without a tool call   | 1       | `server/browser/page.ts`, `tools.ts`, `vault-tools.ts`, `scope.ts`, `context.ts`                                                     |
| 3 The host reports checks          | 1       | `apps/app/desktop`, `src/desktop`, `local-backend/control.ts`                                                                        |
| 4 Settings UI                      | 1       | `web/settings`                                                                                                                       |
| 5 The Mac's side                   | 1, 2, 3 | `server/browser/relay/host.ts`, `partition.ts`, `check-route.ts`, `desktop.ts`, `api.ts`, `keyed-routes.ts`, `lib/runtime.server.ts` |
| 6 Cake's side                      | 1, 2    | `server/browser/relay/client.ts`, `link/pane.ts`, `scope.ts`, `tools.ts`, `actions.ts`, `dashboard`                                  |
| 7 The page                         | 3, 6    | `web/browser`, `web/runs/side-panes`, `web/dashboard`                                                                                |
| 8 Two backends in one test         | 5, 6    | one new test file                                                                                                                    |
| 9 Docs                             | all     | `apps/site`, this file                                                                                                               |

Slices 2 and 6 both edit `scope.ts` and `tools.ts`, so 6 starts after 2 lands. Slices 3 and 5 both edit `runtime.server.ts`, so 5 starts after 3 lands. Slices 5 and 6 share only slice 1's contract.

### Slice 0: prove the mark on the real app

**Goal.** Show that the three native behaviours the binding rests on hold in the packaged Mac app. Nothing in a test can show this, and the owner or an agent with the Mac app must run it. If any fails, stop: the plan then needs an Electrobun change (a hook before a tag's view is made, which can refuse it or set its partition), and that request is the next step.

**What to check**, with a throwaway change to `electrobun-host.ts` that is not committed:

1. `BrowserView.on('created', ...)` runs for a pane's view and reports its `partition`.
2. `Session.fromPartition(partition).cookies.set({ name: '__Secure-visor-pane', value: partition, domain: 'visor-pane.invalid', path: '/', secure: true, httpOnly: true, sameSite: 'strict', expirationDate: <ten years> })` returns true for a CEF view's `persist:` partition, both before and after the partition's first view exists. `views.ts` already notes that the first view in a saved profile is made before Chrome has opened it.
3. On that view's target at `127.0.0.1:9433`, `Network.getCookies` with `urls: ['https://visor-pane.invalid/']` returns the cookie, and returns nothing on a target in another partition.

Also note whether the main view's `did-commit-navigation` or `did-navigate` detail is the committed address on macOS, since the host tracks the committed origin with it (`loadWithSession` already uses `dom-ready`'s on macOS).

**Done** when all three hold and the result is written into this file under slice 0, or the plan is marked blocked with what failed.

**Result, 2026-11-22: blocked.** Three probe runs of a staged copy of the packaged app on the M3 (Electrobun 2.0.6), against the owner's running backend, with throwaway partitions `persist:pane-probe-a` to `-d`:

1. **Holds.** `BrowserView.on('created')` fires in the packaged app for every tag's view, with `partition`, `hostWebviewId` 1 and `renderer: 'cef'`. A tag only starts on an animation frame, so in a hidden window the probe had to call `initWebview()` itself.
2. **Holds only on paper.** `Session.fromPartition(p).cookies.set(...)` returns true before and after the partition's first view, and `cookies.get` reads the mark back. But the store it writes isn't the one the CEF pane uses. `libNativeWrapper.dylib`'s cookie calls are WebKit's (`httpCookieStore`, `cookieWithProperties:`, `setCookie:completionHandler:`), so on macOS `Session` reaches the WebKit data store for that partition name. `cookies.get({ name })` also seemed to ignore the name.
3. **Fails.** Each CEF partition is its own CDP browser context (four partitions, four `browserContextId`s). `Network.getCookies` (with and without URLs, before and after `Network.enable`) and `Network.getAllCookies` return no cookies on any probe target, including those whose partition the host marked. `Storage.getCookies` with a target's `browserContextId` answers "Failed to find browser context". In reverse, `Network.setCookie` on a target reads back over CDP, and the host's `cookies.get` never sees it. The two stores are disjoint both ways.

Also seen: only a partition's second view was listed at `127.0.0.1:9433`. The first view in a fresh partition never showed up as a target. On macOS, `did-commit-navigation` and `did-navigate` both carry the committed address as a string, here `http://127.0.0.1:3141/`.

So the host can't write a mark the backend reads over CDP, and the binding above doesn't work on this Electrobun. The next step is the Electrobun request: a hook before a tag's view is made that can refuse it or set its partition, or `Session` reaching CEF's cookie manager for a CEF partition. Item 2 also means `clearBrowser` in [`electrobun-host.ts`](../../apps/app/desktop/electrobun-host.ts), which calls `Session.clearStorageData`, probably leaves a pane's sign-ins in place on macOS. Nobody has checked that yet.

### Slice 0b: prove the check on the real app

**Goal.** Show on the packaged Mac app that a navigation started over CDP is heard by the host, for the right view, without changing the page. It is one run, since the owner's app is quit and reopened for it. If the main checks fail, the same run says which fallback is left.

**How.** Reuse the slice 0 probe (`pane-probe.ts` and `probe-host.patch`, kept outside the repository): the staged copy of the packaged app, the owner's running backend, the revealed window, the forced `initWebview()`, two views per throwaway partition (`persist:pane-probe-a` to `-d`, since a partition's first view is dead), the JSONL log and the cleanup. Nothing is committed. New in the probe: a `Bun.serve` on `127.0.0.1`, port 0, in the host process, since the owner's backend has no check address yet. It answers `/check/<nonce>` with 204, `/page/<nonce>` with a small titled page, and `/mark/<nonce>` with 204 and `Set-Cookie: visor-pane-probe=<random>; HttpOnly; SameSite=Strict; Path=/mark`. In `created`, the probe records each view's id and partition, and listens with `created.on(...)` for `will-navigate`, `did-commit-navigation`, `did-navigate` and `dom-ready`. It logs the view id, the event and the detail's shape.

**What to check**, in this order, so a native failure late in the run costs nothing earlier:

1. **Heard.** On the targets of `b-2` and `c-2`, send `Page.navigate` to `/check/<nonce>`. The host's `will-navigate` listener for that view, and no other, fires with that address. Log the detail's shape (run 1 saw JSON text with `url` and `allowed` on the main view), the milliseconds from sending to hearing, and what `Page.navigate` answers and how fast (`errorText`, or no reply).
2. **Unchanged.** After each, the target's title and address at `/json` are the same, `Page.getNavigationHistory` has the same entries, and the page got no new `dom-ready`.
3. **First.** The main page listens for `b-2`'s `will-navigate` and at once calls `loadURL` with the same address on `c-2`. Then check `b-2` with a new nonce, five times. The host hears `b-2`'s view first every time. This is evidence. The proof is the code path in `webviewEventHandler`.
4. **Forged.** With `Runtime.evaluate` on `c-2`, post a `webviewEvent` message for `will-navigate` through `window.__electrobunEventBridge`, once with `c-2`'s own view id and once with `b-2`'s. Expected: the first is heard as `c-2`'s, and the second is not heard. From the main view, post a forged `did-commit-navigation` for itself carrying `<home origin>/pane-probe`, and note whether the host hears it. On macOS the session code listens only to `dom-ready`, so this touches nothing.
5. **Two at once.** Check `b-2` and `c-2` together with different nonces. Each nonce is first heard from its own view.
6. **Fallback: a page that commits.** On `d-2`, send `Page.navigate` to `/page/<nonce>`. Log which events the host hears, for which view, with what detail.
7. **Fallback: a mark.** Last, since it makes views from the host. `new BrowserView({ renderer: 'cef', partition: 'persist:pane-probe-a', sandbox: true, url: '<responder>/mark/<nonce>', windowId, autoResize: false, startTransparent: true, startPassthrough: true, frame: <parked> })`, up to three times a second apart, until the responder is asked. Then `Network.getCookies` with `urls: ['<responder>/mark/x']` on `a-2`'s target and on `b-2`'s. Log how many tries it took, and whether the cookie shows on `a-2` only.

Also note, for slice 0's open question about `clearBrowser`: set a cookie with `Network.setCookie` on `c-2`, call `Session.fromPartition('persist:pane-probe-c').clearStorageData('all')`, and read it back over CDP.

**Done** when the result is written into this file under slice 0b. Checks 1, 2, 3 and 5 holding means build as planned, with the detail's shape from check 1 written into slice 3. If check 1 fails and check 6 shows a native event that carries the nonce, the binding stays and only the check page changes: it commits, and the backend has to put the start page back. Rework slice 5 before building. If only check 7 holds, the binding becomes a secret cookie that the backend's check address sets in answer to a view the host makes in the partition, read with `Network.getCookies`. That is per partition, costs a hidden view per partition, and needs the binding section reworked. If none hold, stop and send request 2 under "What to ask Electrobun for".

**Result, 2026-11-22: holds. Build as planned.** One run of a staged copy of the packaged app on the M3, against the owner's running backend (log kept beside the probe as `probe-0b.jsonl`):

1. **Heard.** `Page.navigate` to the check address on `b-2` and `c-2` reached the host as that view's `will-navigate`, and no other view's, 4 ms after sending. The detail is JSON text, `{ "url": "<full address>", "allowed": true }`, which is the shape slice 3 parses. `Page.navigate` answered in about 8 ms with `errorText: "net::ERR_ABORTED"`, since the 204 never commits.
2. **Unchanged.** Title, address, history length and index were the same after each check, with no new `dom-ready` or commit.
3. **First.** In five rounds, the host heard `b-2` first every time. The main page's replay on `c-2` came 8 to 10 ms later.
4. **Forged.** A page posting `will-navigate` through `__electrobunEventBridge` is heard for its own view only. Naming another view's id is not heard. The main page's forged `did-commit-navigation` for itself is heard, which confirms the host can't trust the main view's committed origin.
5. **Two at once.** Each nonce was heard first from its own view.
6. **A page that commits.** `will-navigate`, `did-commit-navigation` and `did-navigate` all reach the host for that view, with the address.
7. **A mark.** A view the host made in `persist:pane-probe-a` loaded `/mark/<nonce>` on the first try, and its HTTP cookie showed over CDP on `a-2` only. The fallback works too, if it's ever needed.

`clearStorageData('all')` left a cookie set over CDP in a CEF partition in place. So `clearBrowser` doesn't clear a pane's sign-ins on macOS today. That's a separate bug, outside this plan.

### Slice 1: contract and setting

**Goal.** Everything both sides parse, and the switch.

**Files.**

- Add `packages/shared/src/browser-pane-relay.ts`, since split into the four modules under [Where the code is](#where-the-code-is): `PANE_LINK_PATH`, the schemas above, `PANE_OPERATIONS` (kind, suffix, request, response, request limit, reply limit, deadline per operation), `PaneRefusalSchema`, `PANE_CHECK_PATH = '/api/pane-check'`, `PaneSeenSchema = z.object({ nonce, view: z.int().nonnegative(), partition: z.nullable(z.string().max(200)) })` with a nonce of 32 lowercase hex characters, `PANE_CHECK_WAIT_MS = 3000` and `LINKED_PARTITION = /^persist:visor-linked-([0-9a-f]{16})-([0-9a-f]{16})$/`. Types `PaneOperation`, `PaneRequest<O>`, `PaneResponse<O>`, as `browser-extension-linked.ts` does. `PANE_SEEN_KEEP_MS` lives in the desktop host's `pane-views.ts`, the one place that uses it.
- [`packages/shared/src/settings.ts`](../../packages/shared/src/settings.ts): add `linkedBrowserPane: { schema: z.optional(z.boolean()), restart: 'live' }`. Absent means off.
- [`packages/shared/src/types.ts`](../../packages/shared/src/types.ts), the ticket's `browser`: add optional `partition` (`BrowserPartitionSchema`'s pattern, moved or repeated in shared so the server doesn't import from `src/desktop`) and optional `host` (`{ name: string }`, the computer the pane is on).
- `BrowserPartitionSchema` in [`interactions.ts`](../../apps/app/src/desktop/interactions.ts) already accepts the linked names; don't loosen it.

**Tests.** Each shared module has its own test: each request schema turns down bad input (a `screen` with a slash, a `node` that isn't `e` and digits, a `conversation` with a colon, a `url` past 8192, 51 conversations), `LINKED_PARTITION` matches a built name and not `persist:visor-_general`, `persist:visor-linked` or a ticket key's profile, and `PaneSeenSchema` turns down a nonce of the wrong length or case and a partition past 200 characters.

**Done** when the shared package type checks with no importer yet and the settings tests pass with the new key.

### Slice 2: page calls without a tool call

**Goal.** The Mac runs page operations for a request that is not a tool call, so the page functions must stop asking for `ToolExecutionApi` and `Context`. Today they take both only to pass them to `owned.list` and to read `context.abortSignal`. No behaviour changes.

**Files.**

- [`page.ts`](../../apps/app/src/server/browser/page.ts): `OwnedPages` becomes `{ list: (signal?: AbortSignal) => Promise<Set<string>>; open: (url: string, signal?: AbortSignal) => Promise<string> }`. `pages(config, signal?)`, `withPage(config, pageId, signal, work, maxBytes?)` and `mutate(scope, pageId, node, action, value, signal, sites?)` lose `api` and `context`. `saveScreenshot` keeps them: it writes into the conversation's folder.
- [`scope.ts`](../../apps/app/src/server/browser/scope.ts): the resolver already receives `api` and `toolContext` per call, so the Chrome `owned` closures capture them instead of taking them as arguments.
- [`tools.ts`](../../apps/app/src/server/browser/tools.ts) and [`vault-tools.ts`](../../apps/app/src/server/browser/vault-tools.ts): pass `context.abortSignal`.
- Add `relayed?: true` to `BrowserConfig`. `webUrl(value, config)` refuses, when `relayed`, anything but `http` and `https`, and any address on this computer (`isThisComputer` in [`local-address.ts`](../../apps/app/src/server/browser/local-address.ts)), with a `BrowserRefusal` whose refusal is `refused` and `address`.

**Tests.** Update `tools.test.ts` and `scope.test.ts` where they build `owned`. Add to `tools.test.ts` or a new `page.test.ts`: `webUrl` with `relayed` refuses `file:///etc/hosts`, `http://127.0.0.1:3141/`, `http://localhost/`, `http://[::1]/` and `http://app.localhost/`, and allows `https://example.com/`; without `relayed` it behaves as before.

**Done** when the existing browser tool tests pass unchanged in what they assert.

### Slice 3: the host reports checks

**Goal.** The desktop host tells the backend which view tried a check address, and tells an instance's page where this Mac is in the link.

**Files.**

- Add `apps/app/src/desktop/pane-views.ts`, with no Electrobun import so it tests plainly: `createPaneViews({ home, report, now })` returning `{ created(view), navigating(id, detail) }`.
  - `created({ id, partition })` records the partition the view was made with, or `null` when it had none.
  - `navigating(id, detail)` reads the address from the detail, in the shape slice 0b found. It goes on only when the address's origin is `home` and its path is `PANE_CHECK_PATH` plus one `PaneNonce`.
  - A nonce is burned the moment it is first seen, before anything else is decided, and stays burned for `PANE_SEEN_KEEP_MS`, defined here as `PANE_CHECK_WAIT_MS` plus 7 seconds. A nonce already burned is ignored.
  - Then it calls `report({ nonce, view: id, partition })`, with `partition: null` for a view it has no record of. Reports don't wait for each other: the host has already picked the first view.
  - At most 256 burned nonces and 16 reports in flight. Past either, the sighting is dropped and the host goes quiet: it reports nothing until `PANE_SEEN_KEEP_MS` after the last dropped sighting. It never makes room by forgetting a burned nonce. So a flood of forged events can only make panes go missing. It can't turn a later sighting into the first one reported.
- [`electrobun-host.ts`](../../apps/app/desktop/electrobun-host.ts), in `createHostWindow`: import `BrowserView` from `electrobun/main`. Subscribe `BrowserView.on('created', (created) => { panes.created({ id: created.id, partition: created.partition }); created.on('will-navigate', (event) => panes.navigating(created.id, eventData(event)?.detail)); })`, and put the same `will-navigate` listener on the main view. Unsubscribe from `created` on `close`. `report` is a new window option, `paneSeen`, whose failures are swallowed.
- [`control.ts`](../../apps/app/src/server/local-backend/control.ts): two actions, each added to `ControlAction`, `allowedRequest`, the handlers, `ControlExtra` and `BackendClient`. `pane-host` answers `{ address?: string }`: the link's `self` when this instance is linked and `linkedBrowserPane` is on, else nothing. `pane-seen` carries `seen`, parsed with `PaneSeenSchema`, to `OwnerInput.paneSeen`, and answers nothing. Wire `OwnerInput.paneHost` where `launchTiming` is wired; slice 5 wires `paneSeen`. Pass both through [`client.ts`](../../apps/app/desktop/client.ts) and `DesktopApplication` in [`host.ts`](../../apps/app/src/desktop/host.ts) to the window options `paneHost: () => Promise<string | undefined>` and `paneSeen`.
- The bridge: in [`interaction-preload.ts`](../../apps/app/src/desktop/interaction-preload.ts) add `paneHost: () => Promise<string | undefined>` for pages that are not `home`, answered through `__durableDesktopReceive` by request id as `chooseFolder` is, with a 5 second fallback to nothing. In [`interaction-host.ts`](../../apps/app/src/desktop/interaction-host.ts) add kind `pane-host` to the kinds the switching token may send, a `paneHost` adapter, and a delivery that reaches the page the window shows, not only this Mac's (`desktopInteractionDelivery` checks for the home origin, so this needs a delivery bound to the origin that asked). Add `paneHost?` to `DesktopBrowserBridge` in [`interactions.ts`](../../apps/app/src/desktop/interactions.ts).

**Security checks here.** The partition in a report is the host's own record from `created`, never something a page said. A nonce is reported once, for the first view. A dropped sighting silences the host for longer than the backend waits. The address handed to a page is not a secret, and naming a host that isn't one only gets Cake a refusal from that member.

**Tests.**

- `apps/app/src/desktop/pane-views.test.ts`: a view's check is reported with its recorded partition; the same nonce from a second view is not reported; another origin, another path and a malformed nonce are ignored; a view never recorded reports `null`; a failed `report` leaves the nonce burned. The flood: fill the burned list from one view, then a real first sighting, then the same nonce from a second view. Nothing is reported for that nonce, and nothing at all until the quiet time has passed (use `now`).
- [`electrobun-host.test.ts`](../../apps/app/desktop/electrobun-host.test.ts): extend the `electrobun/main` mock with `BrowserView.on`; a created view's `will-navigate` reaches `paneSeen` with its id and partition; the main view's reaches it with `null`; `close` unsubscribes.
- [`interactions.test.ts`](../../apps/app/src/desktop/interactions.test.ts): `pane-host` is answered for the switching token and the answer reaches an instance's page; run the generated preload, as the file already does.
- `control` tests beside the existing ones: `pane-seen` hands a parsed report to `paneSeen` and refuses a malformed one; `pane-host` answers nothing with the setting off, and nothing when unlinked.

**Done** when those pass and `bun run check`'s desktop type check accepts the `BrowserView` use against the devkit.

### Slice 4: settings UI

**Goal.** The owner can turn it on.

**Files.** [`BrowserSettings.tsx`](../../apps/app/src/web/settings/BrowserSettings.tsx): a switch, "Let linked instances use this Mac's browser pane", with a line under it: "A linked instance's chat, open in this window, gets a browser pane here that its agent can use. Each chat has its own sign-ins." Shown only in the desktop app on this computer's own page (`useOwnWindow()`, true where the bridge can restart the backend); it says "this computer's" off macOS. [`sections.ts`](../../apps/app/src/web/settings/sections.ts): add `{ id: 'linkedBrowserPane', label: ... }` to the `browser` section. Follow `docs/internal/ui.md` for the form.

**Tests.** A component test beside the settings tests: the switch saves `linkedBrowserPane: true`, and isn't offered outside the desktop app.

**Done** when the setting saves and reads back, with no restart.

### Slice 5: the Mac's side

**Goal.** The Mac's backend serves the operations, for a linked member, on that member's own panes only.

**Files.**

- [`cdp.ts`](../../apps/app/src/server/browser/cdp.ts) needs nothing new: `Page.navigate` is already among the methods `send` accepts.
- [`desktop.ts`](../../apps/app/src/server/browser/desktop.ts): `createDesktopBrowsers(endpoint, { admit? })`. `admit(target, owner, signal)` runs in `ownTarget`, after `findTarget` and before the target's history is reset or its id recorded; a target it turns down is treated as not found, so the wait ends in `PaneMissing`. Export `Target`. Admitted target ids are remembered per owner, so a reused view isn't asked twice. This Mac's own registry passes no `admit` and is unchanged.
- Add `apps/app/src/server/browser/relay/partition.ts`: `originHash(origin)`, `conversationHash(id)` (first 16 hex of SHA-256, with `node:crypto`) and `linkedPartition(origin, conversation)`. Only the Mac's backend builds these names. The host and Cake only pass them on.
- Add `apps/app/src/server/browser/relay/check-route.ts`: `GET PANE_CHECK_PATH/:nonce` answers 204 with `Cache-Control: no-store` for any `PaneNonce`, the same whether or not anyone waits, and 404 for anything else. It takes no session and no key, holds no state and says nothing. Mount it in [`api.ts`](../../apps/app/src/server/api.ts) before `signedIn`, where a cross-site top-level GET from a pane (no cookie, no `Origin`, `Sec-Fetch-Site: cross-site`, `Sec-Fetch-Mode: navigate`) passes the host, foreign-origin and cross-origin gates. A refusal page there would replace the marked start page.
- Add `apps/app/src/server/browser/relay/host.ts`: `createLentPanes({ endpoint, origin, readSettings, link })`.
  - Its own registry, `createDesktopBrowsers(endpoint, { admit })`, apart from this Mac's. The owner key is `<member key hash>:<conversation>`, never something the request names beyond the conversation.
  - `admit`, in [`check.ts`](../../apps/app/src/server/browser/relay/check.ts)'s `createPaneChecks`: make a nonce, register a wait for it of `PANE_CHECK_WAIT_MS`, then connect to the target and send `Page.navigate` to this backend's own origin plus `PANE_CHECK_PATH` and the nonce. Use `cdp.send` directly, not the navigate helper that turns `errorText` into `NavigationFailed`. Decide on the host's report alone, however the command settles or fails. Accept only a report whose partition equals `linkedPartition(new URL(member.url).origin, conversation)`. Close the connection and drop the wait either way.
  - `seen(report)` resolves the wait for that nonce, once. A report for a nonce nobody waits for is ignored. Wire it to `OwnerInput.paneSeen` in `apps/app/src/lib/runtime.server.ts`, where `launchTiming` is wired.
  - One entry per operation in a table, each taking `(panes, caller, input, signal)`, behind one gate, `serve(operation, caller, input, signal)`. The route has checked the caller with `link.keyedCaller`; `serve` drops the panes of members who left, answers `off` while the setting is off, and runs the entry under the operation's deadline.
  - The page operations call slice 2's `pages`, `withPage`, `snapshotPage`, `capture`, `mutate` and the navigate steps from `tools.ts` (move `navigateTool`'s body into an exported `navigatePage(config, pageId, url, signal)` in `page.ts` so both use it), with `config = { chromeEndpoint: endpoint, relayed: true, owned: { list: () => registry.pages(owner), open: ... } }`. `privateValues` is an empty set. `observations` and `numbering` live here, in an `LRUCache` keyed by owner, so snapshot numbers work across calls; the counter is one per process, as in `createBrowserTools`.
  - `screenshot` shrinks with `sizedScreenshot` to the reply's image limit before answering, sends the type the shrinker produced (PNG, or JPEG when a PNG won't fit), and answers `refused` with `too-large` only for an image still past the limit, or a capture past Chrome's.
  - `state` calls `registry.refresh` then `registry.get` for each conversation, adding `partition`.
  - Errors carry their refusal: `PaneMissing`, `Refused` and the address, stale node and too-large refusals are `BrowserRefusal`s with their code. `ResponseTooLarge` becomes `refused` with `too-large`, and everything else `failed`. Log with LogTape, never an address's query or a page's text.
  - When a member leaves the link, its entries are dropped (`registry.stop`).
- Add `apps/app/src/server/browser/relay/host-route.ts`: `createPaneLinkedRoutes(lent, link)`, a Hono app like [`linked-route.ts`](../../apps/app/src/server/browser-extension/linked-route.ts): `noQuery`, the `linked` gate, then one `post` per `PANE_OPERATIONS` entry with `jsonBody`, which asks `link.keyedCaller` for the caller and hands the call to `serve`. Mount it in [`keyed-routes.ts`](../../apps/app/src/server/keyed-routes.ts) under `PANE_LINK_PATH`.
- [`application.ts`](../../apps/app/src/server/runtime/application.ts): build the lent panes and put them on `Application` as `lentPanes`.

**Security checks here.** The link's key and member check (`linked` and `link.caller`), the setting, the route table as allowlist, Zod on every body with its size limit, the owner key from the caller's key hash, the check in `admit`, `relayed` addresses, and reply sizes. A screen id from the wire is used only to look up the owner's own set (`registry.pages(owner)`).

**Tests**, in `apps/app/src/server/browser/relay/host.test.ts` and `host-route.test.ts`, with a fake CDP endpoint as `desktop.test.ts` and `tools.test.ts` build one:

- A target with the right title that the fake host never reports is never admitted, and `open` ends in `pane-missing`.
- A report with another conversation's partition, another member's, one of this Mac's own, or `null` is not admitted.
- A report for a nonce nobody waits for, a second report for the same nonce, and a report after the wait are ignored.
- A report that arrives before `Page.navigate` settles still admits, and so does one when the command fails.
- With the right report, `open` navigates, and `list`, `snapshot`, `click`, `type`, `navigate` and `screenshot` work on it. The target isn't checked again.
- The check route answers 204 for any well-formed nonce and 404 for anything else (`check-route.test.ts`), and a cross-site navigation with no session reaches it through the mounted app (`host-route.test.ts`).
- A screen id of one of this Mac's own panes, or of another member's, answers `not-found`.
- The setting off answers `off` for every operation; an unknown key answers 401 before the body is read.
- `open` and `navigate` to `file:`, `http://127.0.0.1:9433/json` and `http://localhost:3141/` answer `refused`, `address`. A page that has moved to loopback can't be snapshotted.
- A body over its limit, an unknown path and a query string are refused.
- Every route's reply parses with its response schema. The routes come from a loop over `PANE_OPERATIONS`, so each entry has one.

**Done** when a signed request from a fixture member drives a fake pane end to end and every refusal above is covered.

### Slice 6: Cake's side

**Goal.** Cake's tools, routes and board use a pane on a linked host.

**Files.**

- Add `apps/app/src/server/link/pane.ts`: `paneRequest(state, url, operation, body, signal)`, modelled on `extensionRequest`: parse the request, require a current member, `post` signed with `signedBy`, the operation's own deadline, `readBoundedJson` held to its reply limit, the member checked again after each await, refusals parsed with `PaneRefusalSchema` into a `PaneRefusedError` carrying the code and reason, and the reply parsed with its schema. Expose it as `paneRequest` on the link service in [`service.ts`](../../apps/app/src/server/link/service.ts).
- Add `apps/app/src/server/browser/relay/client.ts`: `createRelayedPanes({ link })`.
  - `connect(address)`: called while a window's dashboard stream is open; accepts only a current member's address that isn't `self`; returns the release. Hosts are kept in connection order.
  - `placement(conversation)`: the host its pane is on while that host is connected, else the last connected, else none. `placed(conversation)` says whether it has a pane there, open or opening.
  - `get`, `open`, `changeTab`, `stop`, `refresh`: the same shapes as `DesktopBrowsers`' for the callers below, going through `paneRequest`. `refresh` sends one `state` per host for the conversations with a pane there, and keeps the last answer for `get`. `get` adds `host: { name }` from the member.
  - `forChat(conversation, host)`: the chat's `PaneRelay` for the tools, with `open` and `run(operation, input, signal)`. `pane-missing` becomes `PaneMissing`, and the mirror's entry is dropped.
  - Each run stamps the board's `driven`, for the pane's icon.
- [`panes.ts`](../../apps/app/src/server/browser/panes.ts): `createChatPanes(own, linked)`. Its `place` says where a chat's pane goes: this instance's own window when it has one and the chat isn't already on a host, else the host from `placement`, else nowhere. [`scope.ts`](../../apps/app/src/server/browser/scope.ts): `resolveBrowserScope` takes the chat panes and returns `{ ...scope, relay }` with no `chromeEndpoint` for a chat placed on a host, else Chrome. The `PaneMissing` fallback to Chrome wraps the relayed `open` exactly as it wraps the local one, and `inChrome` applies to both. The globe ignores `inChrome`, since pressing it is how the chat gets a pane.
- [`tools.ts`](../../apps/app/src/server/browser/tools.ts): each screen tool checks the scope's `relay` and, when there is one, calls its step in `apps/app/src/server/browser/relay/tools.ts`:
  - `screen_open`, `screen_navigate`, `screen_snapshot`: relayed.
  - `screen_list`: relayed pages, plus this machine's devices from `listedDevices`.
  - `screen_click`, `screen_type`, `screen_screenshot`: a device screen runs locally, a page is relayed. The screenshot's image goes through the same output shaping as today; `path` saves it with `saveScreenshot`.
  - `screen_boot`, `screen_swipe`, `screen_press`, `vault_logins`, `vault_save_login`: local, unchanged.
  - `screen_fill_credential`, `screen_fill_login`: throw "This chat's browser is the pane on <host>, and Visor never fills credentials on another computer. Close that pane, or ask the owner to sign in there."
  - Refusals become messages from a table keyed by code and reason, reusing `REFUSALS`' wording.
  - The `scopes` memory key in the wrapper gains the host's address, though numbering for a relayed pane lives on the Mac.
- [`actions.ts`](../../apps/app/src/server/browser/actions.ts): `openBrowser`, `stopBrowser` and `browserTab` go through the chat panes. `frameMessage` throws "Popups can't message their opener in a pane on another computer yet." and `pickInBrowser` throws `WorkflowControlError('unavailable', "Picking doesn't work in a pane on another computer yet.")`. `openBrowser` turns `off` into "The other computer doesn't let linked instances use its browser pane yet. Turn that on in its Settings, Browser."
- [`events.ts`](../../apps/app/src/server/dashboard/events.ts): the stream's query is parsed with `DashboardEventsQuerySchema`, beside `desktop` a `paneHost` that is a URL of at most 2048 characters, and the window it names is connected with `app.browser.connectWindow(window)`, released in `onClose`. The stream is already the owner's authenticated session.
- [`view.ts`](../../apps/app/src/server/dashboard/view.ts): a ticket's `browser` comes from the chat panes' `get`, this instance's own first; `browsing` and `chrome` count both; the board's refresh calls the chat panes' `refresh`, which waits 2 seconds for this instance's own panes and lets linked computers answer in the background.
- [`extensions.ts`](../../apps/app/src/server/runtime/extensions.ts) and `application.ts`: build the relayed panes and the chat panes once and hand them to the scope, the actions and the view.

**Security checks here.** Cake trusts the Mac no more than before: replies are size bounded and schema parsed, `text` is tool output and stays untrusted content for the model as page text already is, and a host is only ever a current member. The stream's `paneHost` can't name a non-member.

**Tests.**

- `link/pane.test.ts`, beside [`browser-extension.test.ts`](../../apps/app/src/server/link/browser-extension.test.ts) and using its fake `fetch`: unsigned or redirected calls fail, a reply over its limit fails, a member removed mid-call fails, each refusal code parses, an unknown refusal is `failed`.
- `relay/client.test.ts`: a non-member's address is refused; the newest host is chosen; a chat stays on its host; a closed stream releases; `pane-missing` throws `PaneMissing` and drops the mirror.
- `scope.test.ts`: own pane first; relayed when there is no window; Chrome when the host says `pane-missing`, and it stays in Chrome until a pane exists; no browser at all still throws the existing message.
- `relay/tools.test.ts`: the two credential tools refuse without a call leaving; a device screen never goes to the host; `screen_list` joins pages and devices; `path` saves locally.
- `actions.test.ts` and the dashboard view's tests: the board shows a relayed pane with its `partition` and `host`.

**Done** when, against a faked host, a chat's tools and routes work with no local window and fall back to Chrome when the host has no pane.

### Slice 7: the page

**Goal.** Cake's page in the Mac's window draws the pane, and shows who drives it.

**Files.**

- [`hooks.ts`](../../apps/app/src/web/browser/hooks.ts): `useDesktopBrowser()` asks `bridge.paneHost()` once per page on another instance and holds the address, or nothing.
- [`views.ts`](../../apps/app/src/web/browser/views.ts): `desktopBrowserSupport(elsewhere, paneHost)`: this computer's own page may use the tag, and another instance's page only once the host's address is known. In `syncDesktopBrowsers`, a ticket whose `browser.partition` is set uses it as the profile; on another instance a ticket without one gets no view. On this computer's own page a `browser.partition` is ignored, so a board can't push a profile name at the home page, and a chat whose pane is on another computer gets no view. `keepBrowserProfile` and `dropBrowserProfiles` skip linked partitions. They clear a profile when this window's board says its chat is gone, and that rule was written for this computer's own chats. A relayed pane's sign-ins are cleared only by the pane's own sign-out, which already goes through `clearBrowser`.
- [`useWorkspace.ts`](../../apps/app/src/web/dashboard/useWorkspace.ts) opens the stream at `dashboardEventsPath(window)`: `{ paneHost }` on another instance with an address, `'own'` on this computer's own page, and no window on another instance without one.
- [`layout.ts`](../../apps/app/src/web/runs/side-panes/layout.ts): remove `BROWSER_ELSEWHERE`. On another instance with no host address, the globe's toast (`LEND_PANE` in [`visibility.ts`](../../apps/app/src/web/browser/visibility.ts)) says "Cake can't use this Mac's browser pane yet.", and its **Open Settings** goes to the switch in this Mac's own Settings. With an address, the globe is the real toggle; a refusal from `open-browser` shows the server's message.
- [`BrowserPane.tsx`](../../apps/app/src/web/browser/BrowserPane.tsx): when `browser.host` is set, the pane's toolbar shows a globe icon ([`PaneHost.tsx`](../../apps/app/src/web/browser/PaneHost.tsx)) whose tooltip says whose agent is using this computer's pane, and which lights up for a few seconds after a tool runs. Hide the picker and its shortcuts for such a pane.
- `hooks.ts`, `useBrowserTabs.ts`: nothing new on the wire; they already post to the conversation's routes, which slice 6 forwards. Favicons for a relayed pane fall back to the letter.

**Tests.** `views.test.ts`: a ticket with `browser.partition` gets a view with that `partition` attribute on another instance and is ignored at home; no host address means no view; a key whose own profile would pass for a linked one, such as `linked-0123456789abcdef-fedcba9876543210`, gets no view at home. `hooks.test.tsx` for the host's answer, `BrowserPane.test.tsx` for the icon and the hidden picker, and `layout`'s test for the two toasts. No broad browser run; if one Chromium file is needed, extend [`views.browser.ts`](../../apps/app/src/web/browser/views.browser.ts) alone.

**Done** when the fixture page, told it is another instance with a host address, renders a pane for a ticket whose board carries a partition.

### Slice 8: two backends in one test

**Goal.** The whole path, with nothing live.

**File.** `apps/app/src/server/browser/relay/relay.test.ts`. Two applications from [`application.fixture.ts`](../../apps/app/src/server/runtime/application.fixture.ts), linked through a `fetch` that hands each one's link calls to the other's keyed routes, as the link tests' fake `fetch` does. The Mac has a fake CDP endpoint whose targets carry titles, and a fake host: when a target is sent to a check address, it calls the Mac's `paneSeen` with that target's partition. If the fixture loads the whole server, add the file to `HEAVY_TESTS` (see [testing](testing.md)).

**Cases.** With the setting on and a target the fake host reports in Cake's partition, Cake's `screen_open`, `screen_snapshot` and `screen_click`, called through the registered tools with a scripted provider, act on the Mac's fake pane. With the setting off the agent hears `off`'s message. With no target, the tool falls back to Cake's configured Chrome fixture. After the Mac removes Cake from the link, Cake's tools are refused and the pane gets no command. A target in one of the Mac's own partitions is never driven; `host.test.ts` covers that.

**Done** when it passes in `bun run test:affected`.

**Result: built, with one departure.** The test serves only the Mac's link address. Cake's address has no route behind it, so Cake never hears the Mac remove it. The removal case checks instead that Cake's tools, still asking, are turned down and send the pane nothing.

### Slice 9: docs

**Files.** [`settings/desktop.md`](../../apps/site/src/content/docs/docs/settings/desktop.md): replace "The pane works only for this computer's own Visor..." with what the setting does, that each instance and chat has its own sign-ins, that credentials and vault logins are never filled in a pane on another computer, that local addresses and files don't open there, and that the agent uses the instance's Chrome when the chat isn't open in the window. The settings page that lists the browser section gets the new switch. Update this file: status, slice 0b's result, and what was built. Run the `unslop` skill on the prose.

**Done** when `bun run check` passes, since it checks the commands docs name.

## Trying it

Rebuild and install the Mac app on the Mac whose window is used, since the host's code ships in the app. Cake's backend and the Mac's backend both need the new build: each holds one end of the contract, and Cake serves the page. Turn the setting on in the Mac's Settings, switch the window to Cake, open a chat and press the globe.

## Known gaps

- A public name that resolves to a loopback address passes the address check. The pane is then on the Mac's loopback, which the Mac's Visor trusts. Checking the resolved address needs CDP's network events or a resolver, and is left for later.
- The check proves which view a target is and what partition it was made with, not which page made the view. The two window-level gaps under "How a pane is bound" stay.
- A page that floods the host with forged events can make relayed panes go missing for a while. It can't get a pane accepted.
- A target with a forged marker gets one navigation attempt that changes nothing before it is refused.
- Picking, popup frame messages and favicons are off for a relayed pane.
- A saved screenshot from a relayed pane is the shrunk image.
- Linked partitions' sign-ins are never cleared when the chat is deleted on Cake, only by the pane's sign-out.
