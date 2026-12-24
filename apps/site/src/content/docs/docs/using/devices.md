---
title: Simulators and emulators
description: Stream an iOS simulator or Android emulator beside a conversation.
---

The device panel streams an iOS simulator or Android emulator beside a conversation. Open it with the phone button next to the browser button, or run **Open device** from the web app's Command Palette. In the Mac app, you can also pick **Simulator** in a new pane. Phones do not offer it.

## Use it

Pick a device from the list; iOS simulators appear first. Stopped devices show **Boot**, and booted devices stream their screen. First-time simulator attach takes about 30 seconds. Dropped streams dim the last frame and auto-reconnect, while startup errors show **Try again**.

- Click or drag the screen to tap, swipe, and scroll.
- Click the screen to type. iOS receives hardware key events including Shift, while `Cmd` shortcuts stay with Visor.
- Use the toolbar for **Home**, **Rotate** on iOS, **Screenshot** (**Save a screenshot** in the Mac app) and **Shut down** to stop the device. To leave it running, use **Close device** in the web app or close the pane in the Mac app.

In the web app, drag the panel's left edge to resize it, or focus that edge with Tab and use the arrow keys. In the Mac app, drag the divider beside the pane. Visor remembers the last device you picked. With Vim on, it acts like the browser pane, and `Ctrl+H/J/K/L` move focus out. In the Mac app those keys do that with Vim off too.

## Agents

Agents drive devices with the [`screen` tool](/docs/using/agent-tools/#visors-browser-and-devices) used for Visor's browser to list, boot, screenshot, tap, swipe, type, and press buttons. The panel does not need to be open. In the Mac app, it opens beside the chat when an agent uses a device.

## What it needs

macOS with Xcode for iOS simulators, or the Android SDK with an emulator image for Android. See [Set up simulators](/docs/connect/simulators/) for checks.
