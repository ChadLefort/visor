---
title: Capture pages from Chrome
description: Send screenshots and element captures from Chrome to a conversation, and let it control a tab.
---

Visor's Chrome extension adds screenshots and element captures to a conversation draft in the desktop app. Review or annotate the capture there, then send it yourself. Capturing does not send a message or start agent work.

You can also let that conversation control the source tab. This is a separate, default-off switch. You don't need a Visor tab or a Visor sign-in in Chrome for either feature.

To install the extension and pair it with Visor, follow [Connect the browser extension](/docs/connect/browser-extension/). This page covers using it once it's paired.

## Choose a destination and capture

1. Keep the destination instance open in the Visor desktop app. A running backend alone is not enough, and a Visor web tab or PWA cannot receive these captures.
2. Open the website in Chrome and open the extension from that tab.
3. Choose an **Instance** and a **Conversation**. The list offers open conversations. To send a capture to an archived one, unarchive it in Visor first. If several Visor desktop windows are open, choose the **Desktop window** by its conversation or instance title, then **Use conversation**.
4. Choose **Capture page** or **Pick element**.
5. Return to the conversation's desktop draft to review the capture. Existing text and captures stay in place. Send when you're ready.

The instance list comes from Visor's synced instances. "This system" identifies the backend you paired with, even when you select another destination. Offline and unchecked instances say so beside their names. An online backend still needs an open desktop receiver to accept a capture.

Once connected, the popup shows **This tab (site) → conversation · instance** at the top, and its footer names the instance it's **Paired with**. On a Chrome page or another page Visor can't use, or after the tab closes or moves to another site, the popup says so instead of offering a destination.

The pressed button shows **Capturing…** while it works, and the result appears right under the buttons. **Capture page** captures the visible viewport, not the whole scrolling page. **Pick element** lets you select with the mouse or Tab and Enter. Escape cancels. Picking closes the popup. If delivery is not confirmed, the page asks you to check the draft before trying again. Reopen the popup for details.

An element capture includes a rectangular screenshot cropped to the element's visible bounds, plus its selector, text, HTML and styles. Off-screen parts are left out. You can select elements on the top-level page, not inside embedded frames. The extension does not capture framework source code.

Captures aren't redacted. Form values, overlapping elements and embedded frames inside the captured area can still appear in the image. Hide sensitive content before capturing, then check the result before sending.

The destination belongs to this tab and source origin. Other tabs do not inherit it. **Change conversation** disconnects the source so you can choose again. Closing the tab, leaving its origin or removing backend host permission invalidates the connection.

Visor reports success only after the desktop accepts the capture. It rejects delivery if the draft is full rather than removing an earlier capture. Delivery waits only briefly. It isn't a queue for an offline desktop. Imported captures follow the existing local draft behavior, not cross-device draft sync.

## Allow agent control

After choosing a conversation, turn on **Allow agent control** only for a tab you want that conversation to use. Pairing or capturing alone leaves it off.

The agent can read visible content, take a viewport screenshot, click, fill ordinary text fields, scroll, navigate and submit forms. It uses the tab's signed-in session, so clicks and submissions can change real data. Use a test account and fixture site when testing this feature.

The tools cannot export cookies or browser storage, run arbitrary JavaScript, or fill password and other protected fields. Screenshots are not redacted and may be downscaled to fit the image limit. They require the source tab to be visible. The extension won't activate an unrelated tab or window to take one.

Approval applies to one conversation, tab and source origin. Disconnecting, reconnecting, re-pairing, closing the tab, leaving its origin or restarting the extension worker requires fresh approval. Grants expire when the worker stops renewing them. Sandboxed conversations cannot use connected tabs, even for inspection. Ticket and task agents still follow their workflow restrictions.

While control is on, the popup names the conversation and the site it can act on, and the toolbar badge reads **Ctrl** instead of **Visor**. The conversation's heading in Visor shows a chip with the Chrome logo and the site. Phones show only the logo.

The chip comes and goes as soon as control starts, ends or lapses, through the conversation's event stream. When the extension is paired with a linked instance instead, the change shows the next time the conversation opens, its stream reconnects or control changes here.

Turn the switch off to stop new commands. It remains usable while a capture or agent action is pending. An action already dispatched may finish, and switching off cannot undo it. If an action times out or its result is lost, inspect the page before trying again. Visor never retries these actions on its own.

The [connected-tab tool reference](/docs/using/agent-tools/#connected-chrome-tabs) lists the tools and explains when agents need a fresh page snapshot.

## Revoke access

In **Settings → Browser extension**, choose **Revoke** for the connection you want to remove. Connections are listed by when they connected. Revoking a connection also ends its agent-control grants. Other connections and existing drafts stay intact. Reconnecting needs a new connection code.

The popup's **Disconnect**, beside the instance it's paired with, also removes its pairing. If the backend cannot be reached to revoke access, the popup says so. Revoke the old connection in **Settings → Browser extension** when it is reachable again.

If the popup can't check its pairing, choose **Try again**, or **Reconnect** to forget the pairing and paste a new connection code.

Removing a pairing does not necessarily remove Chrome's host permission. Manage site access at `chrome://extensions` if you also want to remove that permission.

## Permissions and privacy

The extension installs with `activeTab`, `scripting` and `storage`. Opening its toolbar popup grants temporary access to the source tab. Chrome asks separately for access to the backend named in the connection code. Installing it doesn't grant access to every website. That backend can be any HTTPS address, or plain HTTP on this machine or at a `.local` or `.localhost` name.

Chrome's backend permission covers a scheme and host, not a single port. For example, `http://127.0.0.1/*` covers HTTP ports on that host. The extension still checks the exact backend origin, including its port, and never follows redirects with its access token.

That token stays in extension storage restricted to trusted extension code. Visor stores its hash and revocation details. It is not an owner session cookie or a linked-instance credential, and it does not sync with your profile. Visor forwards requests to linked instances without giving their credentials to Chrome. Backend routes require both the token and the paired extension's origin.

Element metadata is size-limited and filtered, and captured URLs omit query strings and fragments. These checks do not remove sensitive pixels from screenshots. The extension doesn't record the console or network, crawl the full page, or capture unrelated tabs in the background.

## Troubleshooting

- If Settings has no Browser extension section, update the desktop app and backend. Reloading the extension cannot add support to an older Visor build.
- If a connection code has expired or was already used, generate a new one. If you denied host access, choose **Allow access to** again and approve the host shown in the popup, or allow it for the extension at `chrome://extensions`. The popup connects with the code it kept.
- If a reverse-proxy URL returns 403, pair through the local desktop backend instead. The current Visor reverse proxies reject extension-origin POST requests even when their ordinary web pages load. Signing in again on the web won't fix it.
- If an instance is offline, check its backend and linked-instance connection. If capture delivery fails while it is online, keep that destination instance open in the desktop app, then retry.
- If the draft is full, send or remove existing picks before capturing again. The extension will not evict them.
- If capture fails on `chrome://` or another restricted page, try a normal HTTP or HTTPS page. Open the popup from the source tab and keep it visible while capturing.
- The popup follows your system's light or dark mode, not Visor's Appearance theme, since the extension can't read that setting.
- If the popup still shows old behavior after an update, rebuild the extension and reload it, as [updating the extension](/docs/connect/browser-extension/#install-or-update) describes. Check the selected conversation and re-enable control only if you still want it.
