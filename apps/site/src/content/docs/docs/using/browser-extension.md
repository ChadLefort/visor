---
title: Capture pages from Chrome
description: Send screenshots and element captures from Chrome to a conversation, and let it control a tab.
---

Visor's Chrome extension sends screenshots and element captures to a conversation draft in the desktop app. Capturing never sends a message or starts agent work until you send it.

A separate default-off switch lets that conversation control the source tab. Neither feature requires a Visor tab or Visor sign-in in Chrome. For setup and pairing, see [Connect the browser extension](/docs/connect/browser-extension/).

## Choose a destination and capture

1. Keep the destination instance open in the Visor desktop app. A running backend alone, web tab, or PWA cannot receive captures.
2. Open the target page in Chrome and open the extension popup.
3. Choose an **Instance** and an open **Conversation**; unarchive archived chats in Visor first. Then click **Use conversation**.
4. Click **Capture page** or **Pick element**.
5. Review and send the capture from the desktop draft; existing text and captures stay put.

Synced instances populate the list, marking the paired backend as "This system" and labeling offline or unchecked ones. Restricted pages like `chrome://`, closed tabs, or navigating to another site disable destination selection.

- **Capture page.** Captures the visible viewport only.
- **Pick element.** Closes the popup so you pick an element with the mouse or Tab and Enter, or Esc to cancel. You have 20 seconds to pick. Captures a cropped visible screenshot plus selector, text, HTML, and styles for top-level elements only, skipping embedded frames and framework source.
- **Redaction.** Captures are unredacted, so form values, overlapping UI, and embedded frames inside the bounds stay visible. Hide sensitive content first.

Destinations belong to one tab and origin. **Change conversation** resets the target; closing the tab, leaving its origin, or revoking backend host permission clears it.

Captures go to the desktop window showing that conversation, or the only window open. With several windows open and none showing it, open the conversation in one first. Delivery confirms only after the desktop app accepts it. It rejects full drafts without evicting earlier picks, does not queue offline, and uses local drafts rather than cross-device sync.

## Allow agent control

After selecting a conversation, enable **Allow agent control** only for tabs you want that chat to drive. Pairing or capturing leaves it off.

The agent can read visible content, take unredacted viewport screenshots while the tab is visible, click, fill ordinary text fields, scroll, navigate, and submit forms. Screenshots may downscale to fit limits, and the extension never activates background tabs to take them. Because actions use the tab's signed-in session, use test accounts and fixture sites when testing.

The agent cannot export cookies or browser storage, run arbitrary JavaScript, or fill password or protected fields.

- **Scope.** Grants cover one conversation, tab, and origin. Disconnecting, reconnecting, re-pairing, closing the tab, leaving its origin, restarting the worker, or grant expiry requires fresh approval. Sandboxed chats cannot use connected tabs, and ticket or task agents keep their workflow limits.
- **Indicators.** While active, the toolbar badge switches from **Visor** to **Ctrl**, and the chat header shows the site, or how many tabs when there are several. The web app puts the Chrome logo beside it, alone on phones, and the Mac app a globe. The chip updates live over the event stream, or on reopen or reconnect when paired with a linked instance.
- **Stopping.** Toggle off to stop new commands immediately. Already-dispatched actions may still finish and cannot be undone. Visor never retries timed-out actions automatically, so inspect the page first.

See the [connected-tab tool reference](/docs/using/agent-tools/#connected-chrome-tabs) for tool details and snapshot rules.

## Revoke access

In Settings, **Browser extension**, click **Revoke** on a connection, listed by connect time, then confirm with **Revoke access**. Revoking ends its agent-control grants while keeping other connections and drafts; reconnecting needs a new code.

The popup's **Disconnect** also removes its pairing. If the backend is offline, revoke it in Settings later. If verification fails, click **Try again** or **Reconnect** with a new code.

Removing a pairing may leave Chrome's host permission intact; manage site access at `chrome://extensions`.

## Permissions and privacy

The extension requests `activeTab`, `scripting`, and `storage`, granting temporary tab access only when you open the popup. Chrome prompts separately for the backend host in your code, allowing any HTTPS origin, or HTTP on `localhost`, `127.0.0.1`, or `[::1]`.

Chrome's host permission covers all ports on a scheme and host, like `http://127.0.0.1/*`, but the extension enforces the exact backend origin and port and never follows redirects with its token.

The token stays in trusted, non-synced extension storage, and Visor stores only its hash and revocation state. It is not a session cookie or linked-instance credential, and Visor proxies linked-instance calls without exposing credentials to Chrome. Backend routes require both the token and paired extension origin.

Element metadata is filtered and size-limited, and captured URLs strip query strings and fragments. The extension never records console or network traffic, crawls full pages, or captures background tabs.

## Troubleshooting

- **Missing Browser extension in Settings.** Update both the desktop app and backend.
- **Expired code or denied host access.** Make a new code with **New connection code** in the Mac app or **Generate connection code** in the web app. For host access, click **Allow access to** or allow the host at `chrome://extensions`.
- **403 on a reverse-proxy URL.** Pair with the local desktop backend instead; Visor reverse proxies reject extension-origin POST requests.
- **Offline instance or failed delivery.** Confirm the backend and linked instance are online and the destination instance is open in the desktop app.
- **Full draft.** Send or remove existing picks before capturing again.
- **Restricted page.** Use a normal HTTP/HTTPS tab, open the popup there, and keep it visible while capturing.
- **Popup theme mismatch.** The popup follows system light/dark mode rather than Visor's Appearance theme.
- **Stale behavior after update.** Rebuild and reload per [updating the extension](/docs/connect/browser-extension/#install-or-update), then re-check conversation and control settings.
