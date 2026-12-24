---
title: Chrome extension
description: Build and load Visor's Chrome extension, then pair it with the desktop app using a one-time connection code.
---

Visor's Chrome extension sends screenshots and element captures from any Chrome tab to a conversation draft, and can let one conversation control a tab when you allow it. This page covers setup and pairing. [Using the Chrome extension](/docs/using/browser-extension/) covers captures, tab control and revoking.

## Install or update

The extension loads unpacked from a checkout rather than the Chrome Web Store. You need Chrome 120 or newer, a Visor checkout and a matching desktop app with **Settings, Browser extension**.

1. Build the extension from the checkout:

   ```sh
   bun run extension:build
   ```

2. Open `chrome://extensions` and turn on **Developer mode**.
3. Choose **Load unpacked** and select `apps/browser-extension/dist`.
4. Pin **Visor** to the Chrome toolbar.

Keep `apps/browser-extension/dist` in place. After an update, rebuild and choose **Reload** on the extension card at `chrome://extensions`.

## Connect to Visor

![The web app's Settings, Browser extension, after Generate connection code, with the code, a Copy button, when it expires and an empty Connected extensions list](../../../../assets/screenshots/settings-browser-extension.webp)

1. In Visor, open **Settings, Browser extension** and choose **New connection code** in the Mac app, or **Generate connection code** in the web app. Keep Visor open there, because captures arrive in its window.
2. Open the Visor extension in Chrome and paste the code under **Connect your desktop app**. The popup shows the detected backend, such as `Backend: http://127.0.0.1:3141`.
3. Choose **Allow access to 127.0.0.1** and approve Chrome's prompt. If Chrome already allows that host, the button reads **Connect**.
4. Reopen the popup if Chrome's prompt closed it. It will show as paired or **Connecting...**.

![The Chrome extension's popup with a connection code pasted, the backend at 127.0.0.1:3141, and the Allow access to 127.0.0.1 button](../../../../assets/screenshots/extension-popup.webp)

The popup keeps a pasted code until you connect or Chrome restarts. Once paired, the extension appears under **Connected extensions** in Settings.

Each connection code works once and expires after five minutes, so treat it as a temporary secret. Pairing lets the extension list instances and conversations and send captures. Agent tab control is a separate switch, off by default.

### Why Chrome asks for access

The extension installs with only `activeTab`, `scripting` and `storage`. Chrome prompts separately for host access to your backend so the extension cannot reach other sites. Chrome grants access per host rather than per port, and the extension checks the exact backend address and port itself.

## When pairing fails

| Problem                        | What to do                                                                                          |
| ------------------------------ | --------------------------------------------------------------------------------------------------- |
| Invalid code format            | Copy the full connection code from Settings, Browser extension.                                     |
| Chrome denied host access      | Choose **Allow access to 127.0.0.1** again and approve, or allow the site at `chrome://extensions`. |
| Code invalid or expired        | Generate a new code. Each works once for five minutes.                                              |
| Desktop connection unconfirmed | Confirm the desktop app and backend are running, then choose **Connect** again.                     |
| Origin rejected                | Pair over HTTPS or HTTP on loopback (`127.0.0.1`), not plain HTTP on a network address.             |

If **Browser extension** is missing from Settings, update the desktop app. Reloading the extension does not add it.
