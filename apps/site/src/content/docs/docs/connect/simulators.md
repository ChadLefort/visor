---
title: Simulators and emulators
description: What Visor needs to stream an iOS simulator or Android emulator beside a conversation.
---

Visor streams an iOS simulator or Android emulator beside any chat or ticket with touch, typing, Home and screenshots. iOS simulators also rotate. It detects Xcode and the Android SDK automatically and ships its own device hub. See [Using devices](/docs/using/devices/).

## What it needs

| Platform | Requirements                                                                                                                                                                                                         |
| -------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| iOS      | A Mac with Xcode and at least one simulator. Visor detects `/Applications/Xcode.app` even when `xcode-select` points to Command Line Tools. Open Xcode once after you install or update it, or no simulators appear. |
| Android  | Android SDK with platform-tools and emulator (from `ANDROID_HOME`, `ANDROID_SDK_ROOT`, `~/Library/Android/sdk` or `~/Android/Sdk`), plus at least one virtual device from Android Studio's Device Manager.           |

## Check it

Settings, **Simulators** shows where Visor found **Xcode** and the **Android SDK**, or what is wrong, and the version of its **Device hub**.

In any chat, click the phone button beside the browser button and pick a device. In the web app you can also run **Open device** from the Command Palette. In the Mac app, chats on a [linked instance](/docs/settings/instances/#link-instances) don't have the button. Powered-off devices show **Boot**. Phones do not offer the device panel.
