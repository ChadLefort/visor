---
title: Simulators and emulators
description: What Visor needs to stream an iOS simulator or Android emulator beside a conversation.
---

Visor can show an iOS simulator or an Android emulator in a panel beside a chat or ticket, with touch, typing, Home, rotate and screenshots. It finds Xcode and the Android SDK itself and runs the device hub it ships with, so there's nothing to install beyond the platform tools. [Using devices](/docs/using/devices/) covers the panel.

## What it needs

| Platform | Needs                                                                                                                                                                                              |
| -------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| iOS      | A Mac with Xcode and at least one simulator. Visor finds `/Applications/Xcode.app` even when `xcode-select` points at the Command Line Tools.                                                      |
| Android  | The Android SDK with platform-tools and the emulator, from `ANDROID_HOME`, `ANDROID_SDK_ROOT` or `~/Library/Android/sdk`, and at least one virtual device made in Android Studio's Device Manager. |

## Check it

In the Mac app, Settings, **Simulators** lists **Xcode**, **Android SDK** and **Device hub**, each with where Visor found it or what's wrong. It shows "Checking…" while it looks.

Then open a chat, choose the phone button beside the browser button, or the **Open device** command, and pick a device. One that's off shows **Boot**.

Phones don't offer the panel: a phone's screen inside a phone's screen leaves no room for either.
