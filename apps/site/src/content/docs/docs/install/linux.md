---
title: Install on Linux
description: Install the .deb, .rpm or Arch package on x86-64, and what the desktop app does on Linux.
---

Visor ships x86-64 Linux packages that install the desktop app, bundled Bun, `visor` CLI and backend under `/opt` and add Visor to your app menu. For arm64, or a machine without a screen, use [Visor for the terminal](/docs/install/terminal/).

## Install

Download the package and its `.sha256` file from the [latest release](https://github.com/ChadLefort/visor/releases/latest), verify with `sha256sum -c <file>.sha256`, and install:

| Distro                     | Command                                                       |
| -------------------------- | ------------------------------------------------------------- |
| Ubuntu 24.04 or newer      | `sudo apt install ./visor-desktop_<version>_amd64.deb`        |
| Fedora 42 or newer         | `sudo dnf install ./visor-desktop-<version>-1.x86_64.rpm`     |
| Arch, Manjaro, EndeavourOS | `sudo pacman -U visor-desktop-<version>-1-x86_64.pkg.tar.zst` |

Packages pull in WebKitGTK, GTK, AppIndicator and `git`. [VMs](/docs/using/vms/) for chats, tickets, crons and worktrees need KVM and devvm itself.

Packages aren't GPG-signed; verify downloads with the `.sha256` file.

## First launch

Open Visor from your app menu. The desktop app signs in automatically with your device key and opens the [setup page](/docs/install/first-launch/). Browsers (even on the same machine) require the password from step 1 of setup ([signing in](/docs/install/signing-in/)).

## Close and quit

[The window](/docs/settings/desktop/#the-window-on-linux-and-windows) has its own buttons and a ☰ menu in place of a title bar. Closing it quits the desktop app while leaving the backend running for crons, Discord and remote devices. Relaunch from your app menu, or stop the backend from Settings, Background (**Stop Visor's backend**). The same page has **Start Visor when you log in**.

## Update and uninstall

When a newer version is out, Settings, Advanced says so, with a link to its release notes ([new versions](/docs/settings/settings/#new-versions)). Installing a package takes your password, so Visor shows you the command for your distro and doesn't run it.

Before you install a newer package, choose **Stop Visor's backend** in Settings, Background, which also quits the app. Otherwise the old version's backend keeps running. Then use the same install command.

To uninstall, stop the backend in Settings, Background, then run `sudo apt remove visor-desktop`, `sudo dnf remove visor-desktop` or `sudo pacman -R visor-desktop`. Delete `~/.config/visor` if you also want to remove your profile data ([where your data lives](/docs/install/data/)). [Backups](/docs/install/data/#backups) in `~/.visor-backups` hold copies of that data and your model sign-ins, and the sign-ins themselves are in `~/.pi/agent/auth.json`, which Pi uses too. If you clicked **Use in Terminal and add its skill**, also delete the `~/.local/bin/visor` link and, if you don't want it, `~/.agents/skills/visor-cli`.

## Voice tools

Voice messages require `ffmpeg`, `whisper.cpp` and Piper, which the packages don't install ([voice](/docs/connect/voice/)).
