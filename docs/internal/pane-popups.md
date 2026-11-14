# Pane popups

Electrobun's CEF cancels every popup and reports it as a new-window event, so in the browser pane `window.open` returns null and the page it opens has no `window.opener`. Each view's preload ([`popups.ts`](../../apps/app/src/web/browser/popups.ts)) stands in for both, and the pane ([`views.ts`](../../apps/app/src/web/browser/views.ts)) relays between the two tabs. The user-facing behaviour is in the [desktop app docs](../../apps/site/src/content/docs/docs/settings/desktop.md#sign-in-popups).

## Messages between the two tabs

The opener's `window.open` sends the pane the popup's address and gets back a frozen window handle. The pane opens the popup in a tab whose view gives its pages a `window.opener`. Either side's `postMessage` goes to the pane as plain JSON, and the pane delivers it with `executeJavascript` only to a page at the origin the sender named.

Any page can call Electrobun's host bridge itself, so the origin a message reports counts only once its document confirms it. The pane asks the page now in the sender's view to confirm with a random token, and the preload confirms only for the document that sent it and only from the origin it read before the page's scripts ran.

That origin is `window.origin`, not `location.origin`. A page its server sandboxes, with CSP `sandbox allow-scripts`, has an opaque origin, `"null"`, while its location still names the site, so it could otherwise speak for that site. A page with an opaque origin sends nothing through the bridge, and a delivery for a named origin reaches only a page really at it.

## Frames of the opener

Firebase's auth handler, back from the provider, loops over `window.opener.frames`, reads each frame's `location`, and posts `sendAuthEvent` with a `MessagePort` to the frame whose URL has its `apiKey` and `appName`. It wants `{status: 'ack'}` on the port within 50 ms and `{status: 'done'}` within 3 s, and retries for 20 s. With no frame it falls back to `localStorage`, which storage partitioning keeps from a frame on another site, so the sign-in hangs and ends with `auth/popup-closed-by-user`.

- **Snapshot.** At `window.open` the opener's preload lists its frames: a same-origin frame's `location.href`, otherwise the `src` of the element whose `contentWindow` it is. The pane keeps only web addresses at the popup's first origin, at most 50, without fragments: gapi gives Firebase's frame a fragment that changes every load.
- **Preload.** The handler reads the frames once, with no retry and no network wait first, so they're built into the popup view's preload. Electrobun fixes a view's preload when it creates the view, so a free popup view is reused only for a popup with the same frames, and others get a new view. Views are never removed, so a conversation gets at most four popup views with frames; past that a popup gets a view with none, where messages to frames go nowhere.
- **Proxies.** A frame's proxy shows `location.href` and `origin` only to a page of that frame's origin, read once at preload time, and throws `SecurityError` otherwise. Its `postMessage` takes one `MessagePort` and nothing else; every other transfer throws `DataCloneError`, as the opener's and handle's `postMessage` do. It answers `ack` on the port at once, with the message's `eventId` and `eventType`, then relays the message and keeps the port until the pane answers.
- **Delivery.** Electrobun injects preloads only into main frames and `executeJavascript` reaches only the main frame, so the backend delivers through the CEF DevTools port ([`frames.ts`](../../apps/app/src/server/browser/frames.ts)). It connects to the opener's page target, sets `Target.setAutoAttach` with `flatten` to reach the frame's own target (a frame from another site is out of process), falls back to an in-process child frame (matching addresses without fragments, which Chrome leaves off a frame's URL), creates an isolated world there and runs a self-post: `window.postMessage(data, location.origin, [port])` with a fresh `MessageChannel`. That is a real message from the frame's own origin, which Firebase's frame accepts. The first reply that isn't an `ack` goes back to the popup's port. Each delivery holds a DevTools connection, so a popup has one in flight and the pane drops the rest; Firebase sends one at a time and retries.
- **Time.** Firebase's handler waits 3 s for an answer after the `ack`, then sends again, for 20 s. The pane gives a message 2.8 s from reaching it, the page's confirmation included, then cancels its request, so the popup's turn is free before the handler's next try. The backend gives a delivery 2.5 s of that, from listing Chrome's pages to the frame's reply, connections included. Just before the self-post it gives the frame up to 1.5 s, but no more than is left, and posts nothing with under 0.5 s left: a message posted without time for the reply to come back would reach the frame twice, once more with the retry.

## The security rule

A popup's message reaches a frame only when all of these hold:

1. The popup is linked to the opener tab that opened it, in the same conversation's pane (`views.ts`).
2. The frame is in the popup's snapshot, at the popup's first origin, and has the origin the sender reported; the target origin is that origin or `*` (`views.ts`).
3. The sender's document confirms it sent the message from that origin (`views.ts`, `confirmScript`).
4. Both tabs belong to the conversation's browser, and the popup's page, asked in an isolated world, has that real origin (`desktop.ts`), never what the page said. A sandboxed page answers `"null"`.
5. The frame target's URL matches the snapshot and its document is still at that origin when the self-post runs (`frames.ts`).

Only plain JSON passes, at most 60 KB per frame message, inside the API's 64 KB body limit.

Storage partitioning stays on; Visor adds no Chromium flags for this.

## Diagnosing a sign-in

Set `VISOR_LOG_LEVEL=debug` in your shell profile and restart Visor. A packaged app writes `~/.config/visor/backend.log`; from source, logs go to the terminal. The backend then logs one line for each popup message to a frame, never its contents, which carry auth tokens: `A popup message got a reply.`, or `A popup message got no reply:` with the step it stopped at.

| Step                               | Meaning                                                                                                                                           |
| ---------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------- |
| `registry miss`                    | The popup's or opener's tab isn't one of the conversation's tabs with a page, or both are the same page.                                          |
| `no page target`                   | Chrome no longer lists one of the two pages.                                                                                                      |
| `origin mismatch`                  | The popup's page, asked through Chrome, or the frame isn't at the origin the message named.                                                       |
| `no frame target`                  | The opener's page has no frame at that address now.                                                                                               |
| `no reply`                         | The frame didn't answer within 1.5 s, or its page left that origin.                                                                               |
| `timeout while …`, `error while …` | A step ran past the 2.5 s budget, left too little of it to post, or failed: listing pages, asking the popup's origin, or delivering in the frame. |

The request log beside it shows each `POST /api/tickets/:key/browser-frame`. A popup that hangs without these lines never sent the pane a frame message, or the pane refused it. In the popup's DevTools, `window.__visorPopups` shows the preload ran, which Electrobun adds by rewriting the page's HTML after its `<head>`, and `window.opener.frames.length` counts the frames the popup knows.

## Tests

- [`popups.test.ts`](../../apps/app/src/web/browser/popups.test.ts) runs the preload in a stand-in window: frame exposure, the `ack` and reply on the port, and refused transfers.
- [`views.test.ts`](../../apps/app/src/web/browser/views.test.ts) covers the pane's link, origin and size rules.
- [`desktop.test.ts`](../../apps/app/src/server/browser/desktop.test.ts) covers the backend's origin rule against a fake CEF.
- [`views.browser.ts`](../../apps/app/src/web/browser/views.browser.ts) reproduces Firebase's protocol without Google in real Chrome: views are real pages bridged by [`view-pages.fixture.ts`](../../apps/app/src/web/browser/view-pages.fixture.ts), the app page and auth frame are on different sites, and the fake backend delivers through a DevTools session on the frame's target with the product's `frames.ts`.
