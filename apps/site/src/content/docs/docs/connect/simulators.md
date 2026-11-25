---
title: Simulators and emulators
description: What Visor needs to stream an iOS simulator or Android emulator beside a conversation.
---

Visor streams an iOS simulator or Android emulator beside any chat or ticket with touch, typing, Home, rotate and screenshots. It detects Xcode and the Android SDK automatically and ships its own device hub. See [Using devices](/docs/using/devices/).

## What it needs

| Platform | Requirements                                                                                                                                                                              |
| -------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| iOS      | A Mac with Xcode and at least one simulator. Visor detects `/Applications/Xcode.app` even when `xcode-select` points to Command Line Tools.                                               |
| Android  | Android SDK with platform-tools and emulator (from `ANDROID_HOME`, `ANDROID_SDK_ROOT` or `~/Library/Android/sdk`), plus at least one virtual device from Android Studio's Device Manager. |

## Check it

In the Mac app, Settings, **Simulators** checks **Xcode**, **Android SDK** and **Device hub** (`Checking...`), showing detected paths or errors.

In any chat, click the phone button beside the browser button (or run **Open device**) and pick a simulator. Powered-off devices show **Boot**. Phones do not offer the device panel.
