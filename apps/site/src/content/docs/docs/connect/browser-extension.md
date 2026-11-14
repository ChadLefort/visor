---
title: Chrome extension
description: Build and load Visor's Chrome extension, then pair it with the desktop app using a one-time connection code.
---

Visor's Chrome extension adds screenshots and element captures from any Chrome tab to a conversation draft in the desktop app, and can let one conversation control that tab when you allow it. This page installs and pairs it; [using the Chrome extension](/docs/using/browser-extension/) covers capturing, agent control and revoking.

## Install or update

The extension is an unpacked build, not a Chrome Web Store download. You need Chrome 120 or newer, a checkout of Visor, and a desktop app from the same version that has **Settings → Browser extension**.

1. From the checkout, build it:

   ```sh
   bun run extension:build
   ```

2. Open `chrome://extensions` and turn on **Developer mode**.
3. Choose **Load unpacked** and select `apps/browser-extension/dist` in the checkout.
4. Pin **Visor** to the Chrome toolbar.

Keep that folder in place. After an update, rebuild and choose **Reload** on the extension's card at `chrome://extensions`.

## Connect to Visor

![Settings, Browser extension, after Generate connection code, with the code, a Copy button, when it expires and an empty Connected extensions list](../../../../assets/screenshots/settings-browser-extension.webp)

1. In the desktop app, open **Settings → Browser extension** and choose **Generate connection code**. The code shows under **Connection code** with when it expires.
2. Open the Visor extension in Chrome. Under **Connect your desktop app**, paste the code into **Connection code**. The popup shows the backend it found, like `Backend: http://127.0.0.1:3141`.
3. Choose **Allow access to 127.0.0.1** and approve Chrome's prompt. If Chrome already allows that host, the button reads **Connect** instead.
4. The extension connects as soon as Chrome grants access. Chrome's prompt often closes the popup; that's fine. Open it again and it's paired, or still **Connecting…**.

![The Chrome extension's popup with a connection code pasted, the backend at 127.0.0.1:3141, and the Allow access to 127.0.0.1 button](../../../../assets/screenshots/extension-popup.webp)

The popup keeps the pasted code until you connect or Chrome restarts, so closing it never loses the code. Once paired, its footer names the instance it's **Paired with**, and Settings lists the extension under **Connected extensions**.

The connection code works once and expires after five minutes. Treat it as a temporary secret. Pairing lets the extension list your instances and conversations and deliver captures. It doesn't give agents control of a tab; that's a separate switch, off by default.

### Why Chrome asks for access

The extension installs with only `activeTab`, `scripting` and `storage`. Chrome asks separately for access to the backend's host, so the extension can't reach every site. Chrome's permission covers a host, not a port; the extension still checks the exact backend address, port included.

## When pairing fails

| Message                                                                                              | What to do                                                                                          |
| ---------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------- |
| Paste a valid connection code from Visor.                                                            | Copy the whole code from Settings → Browser extension.                                              |
| Chrome didn't allow access to 127.0.0.1. Choose Allow access and approve Chrome's prompt to connect. | Choose **Allow access to 127.0.0.1** again and approve, or allow the site at `chrome://extensions`. |
| The connection code is invalid or expired.                                                           | Generate a new code. Each one works once, for five minutes.                                         |
| Visor did not confirm the desktop connection.                                                        | Check the desktop app and its backend are running, then **Connect** again.                          |
| Browser extension pairing requires an HTTPS Visor origin or HTTP on loopback.                        | Pair with the local desktop app at 127.0.0.1, not a plain HTTP network address.                     |

If Settings has no Browser extension section, update the desktop app; reloading the extension can't add it.
