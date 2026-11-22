# Browser pane relay (plan)

Status: planned, not built. Today the browser pane works only for this computer's own Visor. A linked instance's chat, shown in the same desktop window, gets a toast saying so, and its backend doesn't count the window as a desktop app (`onAnotherInstance` in [`desktop-bridge.ts`](../../apps/app/src/web/shared/desktop-bridge.ts)).

This plan lets a linked instance's chat, open in this Mac's window, use this Mac's pane. It is written for agents building it slice by slice. The examples call the instance that owns the chat Cake and the computer whose window shows it the Mac.

## Why it doesn't work now

The pane is a CEF view in the Mac app. The backend that owns a chat opens its tabs, and that chat's `screen_` tools drive them over CDP at `127.0.0.1:9433` ([`desktop.ts`](../../apps/app/src/server/browser/desktop.ts)). The backend accepts only loopback CDP addresses ([`cdp.ts`](../../apps/app/src/server/browser/cdp.ts)). For a Cake chat in the Mac's window, the owning backend is Cake, and the CDP port is on the Mac.

## Approach: relay page operations, not CDP

Opening CDP to another machine, even through a filter, is the wrong layer. A CDP connection reaches every target and every browser context: `Network.getAllCookies`, `Storage.*`, `Target.createBrowserContext`, downloads and file choosers. A filter has to get all of that right forever.

The relay carries a short list of operations over the link's signed `post` ([`trade.ts`](../../apps/app/src/server/link/trade.ts)), as the browser extension's relay does ([`link/browser-extension.ts`](../../apps/app/src/server/link/browser-extension.ts), [`browser-extension-linked.ts`](../../packages/shared/src/browser-extension-linked.ts)). The Mac's backend runs them on its own pane with the code it already has. Cake never sees a CDP socket, a target's debugger address or a cookie.

Three parties take part:

- **Cake's backend** owns the chat. Its `screen_` tools and its pane routes send operations to the Mac instead of to a local registry.
- **Cake's page**, in the Mac's window, draws the pane: it makes the `electrobun-webview` views, as this computer's own page does today ([`views.ts`](../../apps/app/src/web/browser/views.ts)).
- **The Mac's backend** finds those views over loopback CDP and runs the operations. The Mac's desktop host vouches for which views belong to Cake.

## What the code says, and what was decided

### How a pane is bound to its instance

This was the main open question. The answer: it can be done soundly without changing Electrobun, with one native behaviour to prove on the real app first (slice 0).

What Electrobun 2.0.6 gives, read from the devkit Hutch projects into `apps/app/.hutch/devkit/api` (the npm package is only a bootstrap, so there is nothing under `node_modules` to read or patch):

- The window has one main view, and `load()` in [`electrobun-host.ts`](../../apps/app/desktop/electrobun-host.ts) navigates it between instances. Every page, this Mac's and Cake's, sends `webviewTagInit` with the same `hostWebviewId`, which the page supplies itself (`preload/webviewTag.ts`). `internalBridgeHandler` in `sdks/main/proc/native.ts` is handed the sending view's native id and never compares it with the message.
- There is no hook before a view is made. `BrowserView.on('created', handler)` (`sdks/main/core/BrowserView.ts`) runs in the host process right after `new BrowserView`, with the view's `id`, `partition` and `hostWebviewId`. The host can't refuse the view or change its partition, and views are never removed ([`views.ts`](../../apps/app/src/web/browser/views.ts) says why).
- Nothing orders a bridge message against the main view's navigation events. A page that makes a tag and then switches instance can have its tag counted under the next page's origin.
- `Session.fromPartition(partition).cookies.set(cookie)` writes a cookie into a partition from the host process. `Cookie` takes `name`, `value`, `domain`, `path`, `secure`, `httpOnly`, `sameSite` and `expirationDate`.
- The backend finds a pane by the title its start page carries, `visor:<tab id>` ([`start-page.ts`](../../apps/app/src/web/browser/start-page.ts), `findTarget` in `desktop.ts`). The page that made the view writes that title, and any site shown in any pane can set its own title. `/json` lists no partition.

So "the host knows which page made the tag" only means "the origin the main view had committed when the message arrived", and on its own that can be raced. A title alone can be forged by a site in one of this Mac's own panes that is told the marker. Neither is enough alone. The binding uses three checks together:

1. **A namespace per instance.** A relayed pane's partition is `persist:visor-linked-<origin hash>-<conversation hash>`. Each hash is the first 16 hex characters of a SHA-256, of the instance's origin and of the conversation id. This Mac's own partitions are `persist:visor-<ticket key>`, `persist:visor-_general` and `persist:visor-_project-<hash>` ([`profiles.ts`](../../apps/app/src/web/browser/profiles.ts)). Ticket keys can't be `linked-...`; slice 3 adds a test that says so.
2. **The host marks the partition.** On `created`, the host looks at the view's partition. If it is in the linked namespace, and its origin hash is the hash of the origin the main view has committed, the host writes a cookie into that partition: name `__Secure-visor-pane`, domain `visor-pane.invalid`, path `/`, `secure`, `httpOnly`, value the partition's name. No page can read it (`httpOnly`, another site's). No page or network can write it: `.invalid` never resolves, and a `__Secure-` cookie is only accepted from HTTPS, which needs a certificate nobody can get for that name. The host is the only writer.
3. **The backend reads the mark from the target itself.** After finding a target by its marker, the Mac's backend sends `Network.getCookies` with `urls: ['https://visor-pane.invalid/']` on that target's own CDP connection, and takes the target only when the cookie's value is exactly the partition it expects for that member and conversation. A target in one of this Mac's own partitions has no such cookie, whatever its title says. A target in another instance's or another conversation's partition has a different value.

The marker stays what it is today, a random UUID, but for a relayed pane the Mac's backend makes it and sends it to Cake only in a signed reply.

Why the race doesn't matter: the cookie's value is the partition's own name, and the host writes it only when the name's origin hash matches the committed origin. A view of this Mac's page counted under Cake's origin has a partition outside the namespace, so nothing is written. A view of Cake's page counted under this Mac's origin, or another instance's, gets no cookie, and the pane just doesn't appear. Every wrong guess fails closed.

What this proves and what it doesn't. The proof is per partition: "a page at this instance's origin made a view in this partition, in this window, at some time". It is not per view. That is enough here, because the marker picks the view and the partition decides what it can see. The cookie outlives the app, which is right: the name-to-origin tie never changes.

Two gaps exist today and this plan leaves them alone, since they concern what a linked instance's page may do in the window, not what its backend may do over the link:

- Any page in the window can make a view in any partition, with a preload of its choosing, so a linked instance's page can already read what this Mac's panes are signed in to. Closing that needs a veto before creation, which is an Electrobun change worth asking for upstream.
- `clear-browser` accepts the switching token for any `persist:visor-*` partition ([`interaction-host.ts`](../../apps/app/src/desktop/interaction-host.ts)), so another instance's page can clear this Mac's sign-ins.

### The other open questions

- **Two windows showing the same chat.** A chat keeps the host its pane is on while that host's window stays connected. A chat with no pane uses the window that connected last.
- **Cake has a desktop window of its own.** Its own pane wins, as today. A relayed host is used only when Cake has no window, or the chat already has a relayed pane.
- **Picking an element.** `pickInBrowser` uses the pane's CDP address ([`pick.ts`](../../apps/app/src/server/browser/pick.ts)), so it would need operations of its own. It is off for a relayed pane in this plan, with a message that says so. Popup frame messages (`frameMessage`) and tab favicons are off too. Popups still open as tabs.
- **`screen_press`** is for devices only ([`device-tools.ts`](../../apps/app/src/server/browser/device-tools.ts)), so it is not relayed. The relayed tools are `screen_list`, `screen_open`, `screen_navigate`, `screen_snapshot`, `screen_screenshot`, `screen_click` and `screen_type`.
- **How Cake's page learns the Mac's address.** `visorDesktop.instances[0].url` is the Mac's loopback origin, not its address in the link. The host asks its backend over the control socket ([`control.ts`](../../apps/app/src/server/local-backend/control.ts)) and gives the answer to the page through the bridge (slice 3).
- **Local addresses.** Over the relay a pane opens only `http` and `https`, never `file:`, and never a loopback or `.localhost` address: on the Mac those are the Mac's files and the Mac's own Visor, which trusts loopback. The existing `webUrl` check runs before and after every operation, so a page that takes itself to loopback can no longer be read or clicked. A public name that resolves to loopback gets through the name check; this is listed under Known gaps.
- **Sizes and time.** A link message is held to `LINK_BODY_BYTES`, about 1.4 MB. A snapshot is at most 400 lines and fits. A screenshot is shrunk on the Mac to what the model takes before it is sent. `findTarget` waits 15 seconds, more than `extensionRequest`'s 12, so the relay has its own sender with its own deadlines.

## The wire

One new file, `packages/shared/src/browser-pane-relay.ts`, holds every schema, path and limit, in the shape of `EXTENSION_LINK_OPERATIONS`. Both backends parse with it. Paths sit under `PANE_LINK_PATH = '/api/link/pane'`, beside the other `LINK_*_PATH` constants' prefix in [`link.ts`](../../packages/shared/src/link.ts).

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
| screenshot | `/screenshot` | `{ conversation, screen }`                                        | `{ image: base64 PNG, width, height }`, shrunk              | 1 KiB         | 1.3 MB      | 30 s     |
| click      | `/click`      | `{ conversation, screen, node: Node }`                            | `{ text }`                                                  | 1 KiB         | 4 KiB       | 30 s     |
| type       | `/type`       | `{ conversation, screen, node: Node, text }`, text at most 4096   | `{ text }`                                                  | 8 KiB         | 4 KiB       | 30 s     |

There is no operation for `screen_fill_credential`, `screen_fill_login`, `screen_boot`, `screen_swipe`, `screen_press`, picking or frame messages. The route table is the allowlist: a path not in it is a 404.

Refusals are one shape, `{ code }` with nothing from a page in it:

| Code           | Status | Meaning                                                                                                                                                                     | What Cake does                                                      |
| -------------- | ------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------- |
| `off`          | 403    | The Mac's setting is off                                                                                                                                                    | Tells the agent and the owner to turn it on in the Mac's Settings   |
| `pane-missing` | 409    | No marked view appeared, or the view failed the binding check                                                                                                               | Throws `PaneMissing`, so `scope.ts` falls back to configured Chrome |
| `not-found`    | 404    | That screen or tab isn't this conversation's                                                                                                                                | Tells the agent to list screens again                               |
| `refused`      | 422    | The page or the address policy refused, with `reason`, one of `REFUSALS`' keys in [`page.ts`](../../apps/app/src/server/browser/page.ts) or `address`, `stale`, `too-large` | Says it in Visor's words, picked by the reason                      |
| `failed`       | 502    | Anything else                                                                                                                                                               | A plain failure message                                             |

`screen_screenshot`'s `path` isn't sent. Cake saves what it received, the shrunk image, and the tool's result says the saved file is the shown size when the pane is on another computer.

## Slices

Order: 0 first, since it can stop the plan. Then 1. Then 2, 3 and 4 side by side: they touch different files. Then 5 and 6 side by side, each after 1 and 2. Then 7, then 8. Slice 9 is last. Each slice ends with `bun run check` and `bun run test:affected` from the repository root, and one commit.

| Slice                            | Needs   | Touches                                                                                             |
| -------------------------------- | ------- | --------------------------------------------------------------------------------------------------- |
| 0 Prove the mark on the real app | nothing | nothing kept                                                                                        |
| 1 Contract and setting           | 0       | `packages/shared`                                                                                   |
| 2 Page calls without a tool call | 1       | `server/browser/page.ts`, `tools.ts`, `vault-tools.ts`, `scope.ts`, `context.ts`                    |
| 3 The host marks partitions      | 1       | `apps/app/desktop`, `src/desktop`, `local-backend/control.ts`                                       |
| 4 Settings UI                    | 1       | `web/settings`                                                                                      |
| 5 The Mac's side                 | 1, 2    | `server/browser/relay/host.ts`, `desktop.ts`, `cdp.ts`, `keyed-routes.ts`                           |
| 6 Cake's side                    | 1, 2    | `server/browser/relay/client.ts`, `link/pane.ts`, `scope.ts`, `tools.ts`, `actions.ts`, `dashboard` |
| 7 The page                       | 3, 6    | `web/browser`, `web/runs/side-panes`, `web/dashboard`                                               |
| 8 Two backends in one test       | 5, 6    | one new test file                                                                                   |
| 9 Docs                           | all     | `apps/site`, this file                                                                              |

Slices 2 and 6 both edit `scope.ts` and `tools.ts`, so 6 starts after 2 lands. Slices 5 and 6 share only slice 1's contract.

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

### Slice 1: contract and setting

**Goal.** Everything both sides parse, and the switch.

**Files.**

- Add `packages/shared/src/browser-pane-relay.ts`: `PANE_LINK_PATH`, the schemas above, `PANE_OPERATIONS` (suffix, request, response, request limit, reply limit, deadline per operation), `PaneRefusalSchema`, `PANE_COOKIE = { name: '__Secure-visor-pane', domain: 'visor-pane.invalid', url: 'https://visor-pane.invalid/' }`, and `LINKED_PARTITION = /^persist:visor-linked-([0-9a-f]{16})-([0-9a-f]{16})$/`. Types `PaneOperation`, `PaneRequest<O>`, `PaneResponse<O>`, as `browser-extension-linked.ts` does.
- [`packages/shared/src/settings.ts`](../../packages/shared/src/settings.ts): add `linkedBrowserPane: { schema: z.optional(z.boolean()), restart: 'live' }`. Absent means off.
- [`packages/shared/src/types.ts`](../../packages/shared/src/types.ts), the ticket's `browser`: add optional `partition` (`BrowserPartitionSchema`'s pattern, moved or repeated in shared so the server doesn't import from `src/desktop`) and optional `host` (`{ name: string }`, the computer the pane is on).
- `BrowserPartitionSchema` in [`interactions.ts`](../../apps/app/src/desktop/interactions.ts) already accepts the linked names; don't loosen it.

**Tests.** `packages/shared/src/browser-pane-relay.test.ts`: each request schema turns down bad input (a `screen` with a slash, a `node` that isn't `e` and digits, a `conversation` with a colon, a `url` past 8192, 51 conversations), `LINKED_PARTITION` matches a built name and not `persist:visor-_general`, `persist:visor-linked` or a ticket key's profile.

**Done** when the shared package type checks with no importer yet and the settings tests pass with the new key.

### Slice 2: page calls without a tool call

**Goal.** The Mac runs page operations for a request that is not a tool call, so the page functions must stop asking for `ToolExecutionApi` and `Context`. Today they take both only to pass them to `owned.list` and to read `context.abortSignal`. No behaviour changes.

**Files.**

- [`page.ts`](../../apps/app/src/server/browser/page.ts): `OwnedPages` becomes `{ list: (signal?: AbortSignal) => Promise<Set<string>>; open: (url: string, signal?: AbortSignal) => Promise<string> }`. `pages(config, signal?)`, `withPage(config, pageId, signal, work, maxBytes?)` and `mutate(scope, pageId, node, action, value, signal, sites?)` lose `api` and `context`. `saveScreenshot` keeps them: it writes into the conversation's folder.
- [`scope.ts`](../../apps/app/src/server/browser/scope.ts): the resolver already receives `api` and `toolContext` per call, so the Chrome `owned` closures capture them instead of taking them as arguments.
- [`tools.ts`](../../apps/app/src/server/browser/tools.ts) and [`vault-tools.ts`](../../apps/app/src/server/browser/vault-tools.ts): pass `context.abortSignal`.
- Add `relayed?: true` to `BrowserConfig`. `webUrl(value, config)` refuses, when `relayed`, anything but `http` and `https`, and any host in `LOOPBACK_HOSTS` or ending `.localhost`, with a new error class `AddressRefused` so slice 5 can map it to `refused` and `address`.

**Tests.** Update `tools.test.ts` and `scope.test.ts` where they build `owned`. Add to `tools.test.ts` or a new `page.test.ts`: `webUrl` with `relayed` refuses `file:///etc/hosts`, `http://127.0.0.1:3141/`, `http://localhost/`, `http://[::1]/` and `http://app.localhost/`, and allows `https://example.com/`; without `relayed` it behaves as before.

**Done** when the existing browser tool tests pass unchanged in what they assert.

### Slice 3: the host marks partitions

**Goal.** The desktop host writes the mark, and tells an instance's page where this Mac is in the link.

**Files.**

- Add `apps/app/src/desktop/pane-partitions.ts`, with no Electrobun import so it tests plainly:
  - `originHash(origin)` and `conversationHash(id)`: first 16 hex of SHA-256, with `node:crypto`.
  - `linkedPartition(origin, conversation)`: the name in the namespace.
  - `createPaneMarks({ home, instances, setCookie })` returning `{ committed(url), created(partition) }`. `committed` records the main view's origin, or nothing while the address isn't this Mac's or a listed instance's. `created` calls `setCookie(partition)` only when `LINKED_PARTITION` matches, the committed origin is not `home`, is a listed instance, and `originHash(committed)` equals the name's first hash.
- [`electrobun-host.ts`](../../apps/app/desktop/electrobun-host.ts), in `createHostWindow`: import `BrowserView` from `electrobun/main`; call `marks.committed` from the main view's navigation event slice 0 found reliable, and set it to nothing on `will-navigate` to another origin; subscribe `BrowserView.on('created', (created) => { if (created.hostWebviewId === view.id) marks.created(created.partition) })`; unsubscribe on `close`. `setCookie` is `Session.fromPartition(partition).cookies.set({...PANE_COOKIE fields, value: partition})`.
- Where this Mac is in the link: add a control action `pane-host` in [`control.ts`](../../apps/app/src/server/local-backend/control.ts) (`ControlAction`, `allowedRequest`, the handler, `OwnerInput.paneHost`, `BackendClient.paneHost`), answering `{ address?: string }`: the link's `self` when this instance is linked and `linkedBrowserPane` is on, else nothing. Wire `OwnerInput.paneHost` where `launchTiming` is wired. Pass it through [`client.ts`](../../apps/app/desktop/client.ts) and `DesktopApplication` in [`host.ts`](../../apps/app/src/desktop/host.ts) to a new `paneHost: () => Promise<string | undefined>` window option.
- The bridge: in [`interaction-preload.ts`](../../apps/app/src/desktop/interaction-preload.ts) add `paneHost: () => Promise<string | undefined>` for pages that are not `home`, answered through `__durableDesktopReceive` by request id as `chooseFolder` is, with a 5 second fallback to nothing. In [`interaction-host.ts`](../../apps/app/src/desktop/interaction-host.ts) add kind `pane-host` to the kinds the switching token may send, a `paneHost` adapter, and a delivery that reaches the page the window shows, not only this Mac's (`desktopInteractionDelivery` checks for the home origin, so this needs a delivery bound to the origin that asked). Add `paneHost?` to `DesktopBrowserBridge` in [`interactions.ts`](../../apps/app/src/desktop/interactions.ts).

**Security checks here.** The mark is written only for a partition whose name carries the committed origin's hash. The address handed to a page is not a secret, and naming a host that isn't one only gets Cake a refusal from that member.

**Tests.**

- `apps/app/src/desktop/pane-partitions.test.ts`: `created` writes for Cake's partition while Cake's page is committed; writes nothing for `persist:visor-_general`, for a ticket's own profile, for another instance's namespace, while this Mac's page is committed, between `will-navigate` and the next commit, and for an origin not in `instances`. No ticket key gives a name `LINKED_PARTITION` matches (`ownProfile` in `profiles.ts` over keys shaped like real ones, and over `linked-0123456789abcdef-0123456789abcdef`, which the test must show is not a key the board can hold, or else slice 7 must refuse it).
- [`electrobun-host.test.ts`](../../apps/app/desktop/electrobun-host.test.ts): extend the `electrobun/main` mock with `BrowserView.on` and `Session.fromPartition().cookies.set`; a created view with another `hostWebviewId` is ignored; the cookie's fields are `PANE_COOKIE`'s.
- [`interactions.test.ts`](../../apps/app/src/desktop/interactions.test.ts): `pane-host` is answered for the switching token and the answer reaches an instance's page; run the generated preload, as the file already does.
- `control` tests beside the existing ones: `pane-host` answers nothing with the setting off, and nothing when unlinked.

**Done** when those pass and `bun run check`'s desktop type check accepts the `BrowserView` and `Session` uses against the devkit.

### Slice 4: settings UI

**Goal.** The owner can turn it on.

**Files.** [`BrowserSettings.tsx`](../../apps/app/src/web/settings/BrowserSettings.tsx): a switch, "Let linked instances use this Mac's browser pane", with a line under it: "A chat on a linked instance, open in this window, can show and drive a pane here. Each instance and chat gets its own sign-ins." Shown only in the desktop app on this computer's own page (`inDesktopApp() && !onAnotherInstance()`); it says "this computer's" off macOS. [`sections.ts`](../../apps/app/src/web/settings/sections.ts): add `{ id: 'linkedBrowserPane', label: ... }` to the `browser` section. Follow `docs/internal/ui.md` for the form.

**Tests.** A component test beside the settings tests: the switch saves `linkedBrowserPane: true`, and isn't offered outside the desktop app.

**Done** when the setting saves and reads back, with no restart.

### Slice 5: the Mac's side

**Goal.** The Mac's backend serves the operations, for a linked member, on that member's marked panes only.

**Files.**

- [`cdp.ts`](../../apps/app/src/server/browser/cdp.ts): add `Network.getCookies` to the methods `send` accepts.
- [`desktop.ts`](../../apps/app/src/server/browser/desktop.ts): `createDesktopBrowsers(endpoint, { admit? })`. `admit(target, owner, signal)` runs in `findTarget`'s two callers, `shownTarget` and `changeTab`, before a target id is recorded; a target it turns down is treated as not found, so the wait ends in `PaneMissing`. Export `Target`. Admitted target ids are remembered per owner, so a reused view isn't asked twice. This Mac's own registry passes no `admit` and is unchanged.
- Add `apps/app/src/server/browser/relay/host.ts`: `createPaneHost({ endpoint, readSettings, link })`.
  - Its own registry, `createDesktopBrowsers(endpoint, { admit })`, apart from this Mac's. The owner key is `<member key hash>:<conversation>`, never something the request names beyond the conversation.
  - `admit`: connect to the target, `Network.getCookies` for `PANE_COOKIE.url`, and accept only one cookie named `PANE_COOKIE.name` whose value equals `linkedPartition(new URL(member.url).origin, conversation)`.
  - One method per operation, each taking `(headers, input, signal)` and answering nothing for an unknown caller, as `linkedList` and `linkedExecute` do in the extension's service. Each starts with: the caller is a member (`link.caller(headers)`), and the setting is on, else `off`.
  - The page operations call slice 2's `pages`, `withPage`, `snapshotPage`, `capture`, `mutate` and the navigate steps from `tools.ts` (move `navigateTool`'s body into an exported `navigatePage(config, pageId, url, signal)` in `page.ts` so both use it), with `config = { chromeEndpoint: endpoint, relayed: true, owned: { list: () => registry.pages(owner), open: ... } }`. `privateValues` is an empty set. `observations` and `numbering` live here, in an `LRUCache` keyed by owner, so snapshot numbers work across calls; the counter is one per process, as in `createBrowserTools`.
  - `screenshot` shrinks with `sizedScreenshot` before answering, and answers `refused` with `too-large` past the reply limit.
  - `state` calls `registry.refresh` then `registry.get` for each conversation, adding `partition`.
  - Errors map to the refusal table: `PaneMissing` to `pane-missing`, `Refused` to `refused` with its key (export the reason from `Refused`), `AddressRefused`, stale node and `ResponseTooLarge` to theirs, everything else to `failed`. Log with LogTape, never an address's query or a page's text.
  - When a member leaves the link, its entries are dropped (`registry.stop`).
- Add `apps/app/src/server/browser/relay/host-route.ts`: `createPaneLinkedRoutes(host, authorized)`, a Hono app like [`linked-route.ts`](../../apps/app/src/server/browser-extension/linked-route.ts): `noQuery`, the `authorized(headers)` gate, then one `post` per `PANE_OPERATIONS` entry with `operationBody` (move `operationBody` from `browser-extension/route.ts` to a shared place if its types allow, else write the same few lines here). Mount it in [`keyed-routes.ts`](../../apps/app/src/server/keyed-routes.ts) under `PANE_LINK_PATH`.
- [`application.ts`](../../apps/app/src/server/runtime/application.ts): build the pane host and put it on `Application`.

**Security checks here.** The link's key and member check (`linked` and `link.caller`), the setting, the route table as allowlist, Zod on every body with its size limit, the owner key from the caller's key hash, the cookie check in `admit`, `relayed` addresses, and reply sizes. A screen id from the wire is used only to look up the owner's own set (`registry.pages(owner)`).

**Tests**, in `apps/app/src/server/browser/relay/host.test.ts` and `host-route.test.ts`, with a fake CDP endpoint as `desktop.test.ts` and `tools.test.ts` build one:

- A target with the right title and no cookie is never admitted, and `open` ends in `pane-missing`.
- A target with the right title and another conversation's partition in its cookie, or another member's, is not admitted.
- With the right cookie, `open` navigates, and `list`, `snapshot`, `click`, `type`, `navigate` and `screenshot` work on it.
- A screen id of one of this Mac's own panes, or of another member's, answers `not-found`.
- The setting off answers `off` for every operation; an unknown key answers 401 before the body is read.
- `open` and `navigate` to `file:`, `http://127.0.0.1:9433/json` and `http://localhost:3141/` answer `refused`, `address`. A page that has moved to loopback can't be snapshotted.
- A body over its limit, an unknown path and a query string are refused.
- A contract test in the shared style: every `PANE_OPERATIONS` entry has a route, and each route's reply parses with its response schema.

**Done** when a signed request from a fixture member drives a fake pane end to end and every refusal above is covered.

### Slice 6: Cake's side

**Goal.** Cake's tools, routes and board use a pane on a linked host.

**Files.**

- Add `apps/app/src/server/link/pane.ts`: `paneRequest(state, url, operation, body, signal)`, modelled on `extensionRequest`: parse the request, require a current member, `post` signed with `signedBy`, the operation's own deadline, `readBoundedJson` held to its reply limit, the member checked again after each await, refusals parsed with `PaneRefusalSchema` into a `PaneRefusedError` carrying the code and reason, and the reply parsed with its schema. Expose it as `paneRequest` on the link service in [`service.ts`](../../apps/app/src/server/link/service.ts).
- Add `apps/app/src/server/browser/relay/client.ts`: `createRelayedPanes({ link })`.
  - `connect(address)`: called while a window's dashboard stream is open; accepts only a current member's address that isn't `self`; returns the release. Hosts are kept in connection order.
  - `hostFor(conversation)`: the host its pane is on while that host is connected, else the last connected, else none.
  - `get`, `open`, `changeTab`, `stop`, `refresh`: the same shapes as `DesktopBrowsers`' for the callers below, going through `paneRequest`. `refresh` sends one `state` per host for the conversations with a pane there, and keeps the last answer for `get`. `get` adds `host: { name }` from the member.
  - `run(conversation, operation, input, signal)` for the tools. `pane-missing` becomes `PaneMissing`, and the mirror's entry is dropped.
  - `driven(conversation)`: when a tool last ran, for the chip.
- [`scope.ts`](../../apps/app/src/server/browser/scope.ts): `resolveBrowserScope` takes the relayed panes. Order: this instance's own pane when it has a window and the chat isn't already on a host; else the host from `hostFor`, returning `{ ...scope, relay: { run, open } }` with no `chromeEndpoint`; else Chrome. The `PaneMissing` fallback to Chrome wraps the relayed `open` exactly as it wraps the local one, and `inChrome` applies to both.
- [`tools.ts`](../../apps/app/src/server/browser/tools.ts): in `createBrowserTools`' wrapper, when the resolved scope has `relay`, call `relayedTool(tool.name, args, scope, api, context)` from a new `apps/app/src/server/browser/relay/tools.ts` instead of the local tool:
  - `screen_open`, `screen_navigate`, `screen_snapshot`: relayed.
  - `screen_list`: relayed pages, plus this machine's devices from `listedDevices`.
  - `screen_click`, `screen_type`, `screen_screenshot`: a device screen runs locally, a page is relayed. The screenshot's image goes through the same output shaping as today; `path` saves it with `saveScreenshot`.
  - `screen_boot`, `screen_swipe`, `screen_press`, `vault_logins`, `vault_save_login`: local, unchanged.
  - `screen_fill_credential`, `screen_fill_login`: throw "This chat's browser is the pane on <host>, and credentials are never filled on another computer. Close that pane, or ask the owner to sign in there."
  - Refusals become messages from a table keyed by code and reason, reusing `REFUSALS`' wording.
  - The `scopes` memory key in the wrapper gains the host's address, though numbering for a relayed pane lives on the Mac.
- [`actions.ts`](../../apps/app/src/server/browser/actions.ts): `openBrowser`, `stopBrowser` and `browserTab` go to the relayed panes when the chat's pane is, or would be, on a host. `frameMessage` answers nothing and `pickInBrowser` throws `WorkflowControlError('unavailable', "Picking doesn't work in a pane on another computer yet.")`. `openBrowser` turns `off` into "Turn on Let linked instances use this Mac's browser pane in that computer's Settings." Add `connectPaneHost`.
- [`events.ts`](../../apps/app/src/server/dashboard/events.ts) and the route that reads the stream's query: beside `desktop`, read `paneHost`, validated as a URL of at most 2048 characters, and call `app.browser.connectPaneHost(address)`, released in `onClose`. The stream is already the owner's authenticated session.
- [`view.ts`](../../apps/app/src/server/dashboard/view.ts): a ticket's `browser` comes from this instance's registry or the relayed mirror; `browsing` and `chrome` count both; the board's refresh also calls the relayed `refresh`, held to 2 seconds as the local one is.
- [`extensions.ts`](../../apps/app/src/server/runtime/extensions.ts) and `application.ts`: build the relayed panes once and hand them to the scope, the actions and the view.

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

- [`desktop-bridge.ts`](../../apps/app/src/web/shared/desktop-bridge.ts): `usePaneHost()`, which asks `bridge.paneHost()` once per page on another instance and holds the address, or nothing.
- [`views.ts`](../../apps/app/src/web/browser/views.ts): `desktopBrowserSupport()` no longer excludes another instance by itself; split it into "the tag exists" and "this page may use it" (`!onAnotherInstance() || host address known`). In `syncDesktopBrowsers`, a ticket whose `browser.partition` is set uses it as the profile; on another instance a ticket without one gets no view. On this computer's own page a `browser.partition` is ignored, so a board can't push a profile name at the home page. `keepBrowserProfile` and `dropBrowserProfiles` skip linked partitions. They clear a profile when this window's board says its chat is gone, and that rule was written for this computer's own chats. A relayed pane's sign-ins are cleared only by the pane's own sign-out, which already goes through `clearBrowser`.
- `useDashboardStream`, which [`useWorkspace.ts`](../../apps/app/src/web/dashboard/useWorkspace.ts) calls: send `paneHost=<address>` beside `desktop=1` when on another instance with an address. On another instance without one, send neither.
- [`layout.ts`](../../apps/app/src/web/runs/side-panes/layout.ts): remove `BROWSER_ELSEWHERE`. On another instance with no host address, the globe's toast becomes "Turn on Let linked instances use this Mac's browser pane in this Mac's Settings", with the Mac's own instance as the place to go. With an address, the globe is the real toggle; a refusal from `open-browser` shows the server's message.
- [`BrowserPane.tsx`](../../apps/app/src/web/browser/BrowserPane.tsx): when `browser.host` is set, a chip in the pane's toolbar, "<instance>'s agent is using this pane" while a tool ran in the last few seconds and "On this Mac for <instance>" otherwise, styled as the extension's control chip is and announced politely. Hide the picker and its shortcuts for such a pane.
- `hooks.ts`, `useBrowserTabs.ts`: nothing new on the wire; they already post to the conversation's routes, which slice 6 forwards. Favicons for a relayed pane fall back to the letter.

**Tests.** `views.test.ts`: a ticket with `browser.partition` gets a view with that `partition` attribute on another instance and is ignored at home; no host address means no view and no `paneHost` on the stream. `hooks.test.tsx` or a new component test for the chip and the hidden picker. `layout`'s test for the two toasts. No broad browser run; if one Chromium file is needed, extend [`views.browser.ts`](../../apps/app/src/web/browser/views.browser.ts) alone.

**Done** when the fixture page, told it is another instance with a host address, renders a pane for a ticket whose board carries a partition.

### Slice 8: two backends in one test

**Goal.** The whole path, with nothing live.

**File.** `apps/app/src/server/browser/relay/relay.test.ts`. Two applications from [`application.fixture.ts`](../../apps/app/src/server/runtime/application.fixture.ts), linked through a `fetch` that hands each one's link calls to the other's keyed routes, as the link tests' fake `fetch` does. The Mac has a fake CDP endpoint whose targets carry titles and per-target cookies. If the fixture loads the whole server, add the file to `HEAVY_TESTS` (see [testing](testing.md)).

**Cases.** With the setting on and a marked target, Cake's `screen_open`, `screen_snapshot` and `screen_click`, called through the registered tools with a scripted provider, act on the Mac's fake pane. With the setting off the agent hears `off`'s message. With no target, the tool falls back to Cake's configured Chrome fixture. A target in one of the Mac's own partitions, given Cake's marker as its title, is never driven. After the Mac removes Cake from the link, every call is refused.

**Done** when it passes in `bun run test:affected`.

### Slice 9: docs

**Files.** [`settings/desktop.md`](../../apps/site/src/content/docs/docs/settings/desktop.md): replace "The pane works only for this computer's own Visor..." with what the setting does, that each instance and chat has its own sign-ins, that credentials and vault logins are never filled in a pane on another computer, that local addresses and files don't open there, and that the agent uses the instance's Chrome when the chat isn't open in the window. The settings page that lists the browser section gets the new switch. Update this file: status, slice 0's result, and what was built. Run the `unslop` skill on the prose.

**Done** when `bun run check` passes, since it checks the commands docs name.

## Trying it

Rebuild and install the Mac app on the Mac whose window is used, since the host's code ships in the app. Cake's backend and the Mac's backend both need the new build: each holds one end of the contract, and Cake serves the page. Turn the setting on in the Mac's Settings, switch the window to Cake, open a chat and press the globe.

## Known gaps

- A public name that resolves to a loopback address passes the address check. The pane is then on the Mac's loopback, which the Mac's Visor trusts. Checking the resolved address needs CDP's network events or a resolver, and is left for later.
- The mark is per partition, not per view, and the two window-level gaps under "How a pane is bound" stay.
- Picking, popup frame messages and favicons are off for a relayed pane.
- A saved screenshot from a relayed pane is the shrunk image.
- Linked partitions' sign-ins are never cleared when the chat is deleted on Cake, only by the pane's sign-out.
