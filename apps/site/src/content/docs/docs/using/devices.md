---
title: Simulators and emulators
description: Stream an iOS simulator or Android emulator beside a conversation.
---

The device panel shows an iOS simulator or Android emulator beside a conversation. Open it with the phone button next to the browser button in a chat or ticket, or the **Open device** command. Phones don't offer it, since a phone's screen inside a phone's screen leaves no room for either.

## Use it

Pick a device from the panel's list, iOS simulators first. One that's off shows **Boot**. A booted one streams its screen. The first view of a simulator can take half a minute while its stream attaches. While it loads, the panel shows a phone at the screen's size and position, and the picture appears in its place. A screen that drops keeps its last picture, dimmed, and reconnects on its own. One that can't start says why and waits for **Try again**.

- Click or drag on the screen to tap, swipe and scroll.
- Click the screen, then type. iOS gets each key as a keyboard key, so Shift and the rest work as on a hardware keyboard. `Cmd` shortcuts and `Ctrl+H/J/K/L` stay with Visor.
- **Home**, **Rotate** (iOS) and **Screenshot** sit in the panel's toolbar, with **Shut down** and **Close**.

To resize the panel, drag its left edge, or focus it and use the arrow keys. The screen scales to fit and keeps its shape. The panel remembers the last device and its width on this device. Closing it leaves the device running; **Shut down** stops it.

With Vim on, the panel is a pane like the browser's. The screen takes every key while it has focus, so `Ctrl+H/J/K/L` move out of it.

## Agents

An agent can use a device too, with the same [`screen_` tools](/docs/using/agent-tools/#visors-browser-and-devices) it uses for its browser. It lists and boots devices, takes a screenshot, and taps, swipes, types and presses buttons from what the screenshot shows. The panel doesn't have to be open.

## What it needs

A Mac with Xcode for iOS simulators, or the Android SDK with an emulator image for Android. [Set up simulators](/docs/connect/simulators/) lists what Visor looks for and where to check it.
