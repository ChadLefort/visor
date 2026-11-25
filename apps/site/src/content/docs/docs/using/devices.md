---
title: Simulators and emulators
description: Stream an iOS simulator or Android emulator beside a conversation.
---

The device panel streams an iOS simulator or Android emulator beside a conversation. Open it with the phone button next to the browser button, or run **Open device**. Phones do not offer it.

## Use it

Pick a device from the list; iOS simulators appear first. Stopped devices show **Boot**, and booted devices stream their screen. First-time simulator attach takes about 30 seconds. Dropped streams dim the last frame and auto-reconnect, while startup errors show **Try again**.

- Click or drag the screen to tap, swipe, and scroll.
- Click the screen to type. iOS receives hardware key events including Shift, while `Cmd` shortcuts and `Ctrl+H/J/K/L` stay with Visor.
- Use the toolbar for **Home**, **Rotate** on iOS, **Screenshot**, **Shut down** to stop the device, and **Close** to leave it running.

Drag the left edge or focus the panel and use arrow keys to resize; width and last device persist per device. With Vim on, it acts like the browser pane, and `Ctrl+H/J/K/L` move focus out.

## Agents

Agents drive devices with the [`screen_` tools](/docs/using/agent-tools/#visors-browser-and-devices) used for Visor's browser to list, boot, screenshot, tap, swipe, type, and press buttons. The panel does not need to be open.

## What it needs

macOS with Xcode for iOS simulators, or the Android SDK with an emulator image for Android. See [Set up simulators](/docs/connect/simulators/) for checks.
