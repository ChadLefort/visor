# Pane popups

Electrobun's CEF cancels every popup and reports it as a new-window event, so in the browser pane `window.open` returns null and the opened page has no `window.opener`. Each view's preload ([`popups.ts`](../../apps/app/src/web/browser/popups.ts)) stands in for both, and the pane ([`views.ts`](../../apps/app/src/web/browser/views.ts)) relays between the two tabs. User docs: [sign-in popups](../../apps/site/src/content/docs/docs/settings/desktop.md#sign-in-popups).

## Messages between the two tabs

- The opener's `window.open` sends the pane the address and gets back a frozen window handle. The popup opens in a tab whose view gives it a `window.opener`.
- `postMessage` on either side goes to the pane as plain JSON, and the pane delivers it with `executeJavascript` only to a page at the origin the sender named.
- **A reported origin counts only once its document confirms it.** Any page can call Electrobun's host bridge, so the pane asks the sender's view to confirm with a random token, and the preload confirms only for the document that sent it.
- **Use `window.origin`, read before the page's scripts run, never `location.origin`.** A page sandboxed by CSP has the opaque origin `"null"` while its location still names the site, so it could otherwise speak for that site. An opaque-origin page sends nothing.

## Frames of the opener

Firebase's auth handler, back from the provider, loops over `window.opener.frames`, finds the frame whose URL has its `apiKey` and `appName`, and posts `sendAuthEvent` with a `MessagePort`. It wants `ack` within 50 ms and `done` within 3 s, retrying for 20 s. Without a frame it falls back to `localStorage`, which storage partitioning hides, and ends with `auth/popup-closed-by-user`.

- **Snapshot.** At `window.open` the opener's preload lists its frames' addresses. The pane keeps only those at the popup's first origin, at most 50, without fragments, since gapi gives Firebase's frame a fragment that changes every load.
- **Preload.** The handler reads the frames once with no retry, so they're built into the popup view's preload. Electrobun fixes a preload at view creation, so a free popup view is reused only for the same frames. Views are never removed, so a conversation gets at most four popup views with frames; past that, frame messages go nowhere.
- **Proxies.** A frame proxy shows `location.href` and `origin` only to a page of that frame's origin, and throws `SecurityError` otherwise. Its `postMessage` takes one `MessagePort` and nothing else (`DataCloneError`). It answers `ack` at once, then relays.
- **Delivery.** Electrobun preloads and `executeJavascript` reach only main frames, so the backend delivers through the CEF DevTools port ([`frames.ts`](../../apps/app/src/server/browser/frames.ts)): attach to the frame's own target (or an in-process child frame), make an isolated world and self-post `window.postMessage(data, location.origin, [port])`. That is a real message from the frame's origin, which Firebase accepts. A popup has one delivery in flight and the pane drops the rest.
- **Time.** The pane gives a message 2.8 s, so the popup is free before Firebase's next 3 s retry. The backend gets 2.5 s of that. It gives the frame up to 1.5 s and posts nothing with under 0.5 s left, since a reply that can't make it back means the retry delivers the message twice.

## The security rule

A popup's message reaches a frame only when all of these hold:

1. The popup is linked to the opener tab that opened it, in the same conversation's pane (`views.ts`).
2. The frame is in the popup's snapshot at the popup's first origin, has the origin the sender reported, and the target origin is that or `*` (`views.ts`).
3. The sender's document confirms it sent from that origin (`views.ts`, `confirmScript`).
4. Both tabs belong to the conversation's browser, and the popup's real origin, asked in an isolated world, matches (`desktop.ts`). A sandboxed page answers `"null"`.
5. The frame target's URL matches the snapshot and its document is still at that origin at the self-post (`frames.ts`).

Only plain JSON passes, at most 60 KB per frame message, inside the API's 64 KB body limit. Storage partitioning stays on; Visor adds no Chromium flags for this.

## Diagnosing a sign-in

Set `VISOR_LOG_LEVEL=debug` in your shell profile and restart Visor. A packaged app logs to `~/.config/visor/backend.log`, a checkout to the terminal. The backend logs one line per popup message to a frame, never its contents, which carry auth tokens: `A popup message got a reply.`, or `A popup message got no reply:` with the step:

| Step                               | Meaning                                                                           |
| ---------------------------------- | --------------------------------------------------------------------------------- |
| `registry miss`                    | A tab isn't one of the conversation's tabs with a page, or both are the same page |
| `no page target`                   | Chrome no longer lists one of the two pages                                       |
| `origin mismatch`                  | The popup's page or the frame isn't at the origin the message named               |
| `no frame target`                  | The opener has no frame at that address now                                       |
| `no reply`                         | The frame didn't answer within 1.5 s, or left that origin                         |
| `timeout while …`, `error while …` | A step ran past the 2.5 s budget, left too little time to post, or failed         |

No such lines beside `POST /api/tickets/:key/browser-frame` in the request log means the popup never sent a frame message, or the pane refused it. In the popup's DevTools, `window.__visorPopups` shows the preload ran, and `window.opener.frames.length` counts the frames it knows.

## Tests

`popups.test.ts` runs the preload in a stand-in window, `views.test.ts` covers the pane's rules, and `desktop.test.ts` the backend's origin rule. [`views.browser.ts`](../../apps/app/src/web/browser/views.browser.ts) reproduces Firebase's protocol in real Chrome without Google, through [`view-pages.fixture.ts`](../../apps/app/src/web/browser/view-pages.fixture.ts) and the product's `frames.ts`.
