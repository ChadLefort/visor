# Pane popups

This page is about the web-based Mac app and the Linux app. In the Mac app a release ships, a popup only opens its address in a new tab (`BrowserTab.swift`), with no `window.opener` and no messages between the two.

Electrobun's CEF cancels popups and fires a new-window event instead, leaving `window.open` returning `null` and opened pages without `window.opener`. Preloads ([`popups.ts`](../../apps/app/src/web/browser/popups.ts)) emulate both, while the pane ([`views.ts`](../../apps/app/src/web/browser/views.ts)) relays messages between tabs. See the user docs for [sign-in popups](../../apps/site/src/content/docs/docs/settings/desktop.md#sign-in-popups).

## Messages between the two tabs

- `window.open` sends the URL to the pane and receives a frozen window handle; the popup tab receives a `window.opener` proxy.
- `postMessage` serializes plain JSON through the pane, which delivers via `executeJavascript` only to a page matching the requested target origin.
- **Document-confirmed origin.** Because any page can call Electrobun's host bridge, the pane challenges the sender view with a random token that the preload confirms only for the sending document.
- **Read `window.origin` early, never `location.origin`.** CSP-sandboxed pages have opaque origin `"null"` even though `location.origin` still names the site. Reading `window.origin` before page scripts run blocks opaque-origin pages from sending messages.

## Frames of the opener

After OAuth redirect, Firebase's auth handler scans `window.opener.frames` for the iframe whose URL carries `apiKey` and `appName`. It then posts `sendAuthEvent` with a `MessagePort`, expects `ack` in 50 ms and `done` in 3 s, and retries for 20 s. Without that frame it falls back to storage-partitioned `localStorage` and fails with `auth/popup-closed-by-user`.

- **Snapshot.** On `window.open`, the opener lists its frames' URLs. The pane keeps up to 50 matching the popup's initial origin, stripping fragments (gapi changes Firebase's fragment on every load).
- **Preload.** Because Firebase checks `frames` once without retrying, snapshots bake into the popup view's preload. Electrobun locks preloads at creation and views aren't removed, so free popup views reuse only for identical snapshots, capped at 4 frame-enabled popup views per conversation.
- **Proxies.** Frame proxies expose `location.href` and `origin` only to same-origin pages (otherwise throwing `SecurityError`). Their `postMessage` accepts one `MessagePort` only (`DataCloneError` otherwise), answers `ack` immediately, and relays.
- **Delivery.** Electrobun preloads and `executeJavascript` reach only main frames, so the backend uses CEF DevTools. It attaches to the frame target or in-process child frame ([`frame-delivery.ts`](../../apps/app/src/server/browser/frame-delivery.ts)), creates an isolated world, and self-posts `window.postMessage(data, location.origin, [port])` ([`frames.ts`](../../apps/app/src/server/browser/frames.ts)). Only one delivery runs in flight per popup, and concurrent ones drop.
- **Timeouts.** The pane budgets 2.8 s (freeing the popup before Firebase's 3 s retry) and gives the backend 2.5 s. The backend waits up to 1.5 s for the frame reply and skips posting if under 0.5 s remain to prevent duplicate delivery on retry.

## The security rule

A popup message reaches an opener frame only when all five checks pass:

1. The popup is linked to its opener tab in the same conversation pane (`views.ts`).
2. The frame appears in the popup's initial-origin snapshot, matches the sender's reported origin, and target origin is that origin or `*` (`views.ts`).
3. The sender document confirms the origin via `confirmScript` (`views.ts`).
4. Both tabs belong to the conversation browser, and the popup's isolated-world origin matches (`desktop.ts`; sandboxed pages return `"null"`).
5. The frame target URL matches the snapshot (`frame-delivery.ts`) and remains at that origin when self-posting (`frames.ts`).

Only plain JSON up to 55 KB of UTF-8 passes, leaving room in the 64 KB request body for the frame and origin. Chromium storage partitioning stays enabled with no extra flags.

## Diagnosing a sign-in

Set `VISOR_LOG_LEVEL=debug` in your shell profile and restart Visor (packaged logs go to `~/.config/visor/backend.log`; checkouts log to terminal). Each frame message logs one content-free line (`A popup message got a reply.` or `A popup message got no reply:` plus the failing step):

| Step                                   | Meaning                                                                 |
| -------------------------------------- | ----------------------------------------------------------------------- |
| `registry miss`                        | Tab not registered for the conversation, or both tabs are the same page |
| `no page target`                       | Chrome no longer lists one of the two pages                             |
| `origin mismatch`                      | Popup or frame origin differs from the reported origin                  |
| `no frame target`                      | Opener has no matching frame at that URL                                |
| `no reply`                             | Frame didn't reply within 1.5 s or navigated away                       |
| `timeout while ...`, `error while ...` | Exceeded 2.5 s budget, under 0.5 s left before post, or step errored    |

If `POST /api/tickets/:key/browser-frame` has no matching log lines, the popup never sent a message or the pane dropped it. In popup DevTools, check `window.__visorPopups` and `window.opener.frames.length`.

## Tests

`popups.test.ts` tests the preload in a mock window, `views.test.ts` tests pane rules, and `desktop.test.ts` tests backend origin checks. [`views.browser.ts`](../../apps/app/src/web/browser/views.browser.ts) replays Firebase's flow in real Chrome without Google using [`view-pages.fixture.ts`](../../apps/app/src/web/browser/view-pages.fixture.ts) and production `frames.ts`.
