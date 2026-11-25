---
title: Install on Linux
description: Install the .deb, .rpm or Arch package on x86-64, and what the desktop app does on Linux.
---

Visor ships x86-64 Linux packages that install the desktop app, bundled Bun, `visor` CLI and backend under `/opt` and add Visor to your app menu.

## Install

Download the package and its `.sha256` file from the [latest release](https://github.com/ChadLefort/visor/releases/latest), verify with `sha256sum -c <file>.sha256`, and install:

| Distro                     | Command                                                       |
| -------------------------- | ------------------------------------------------------------- |
| Ubuntu 24.04 or newer      | `sudo apt install ./visor-desktop_<version>_amd64.deb`        |
| Fedora 42 or newer         | `sudo dnf install ./visor-desktop-<version>-1.x86_64.rpm`     |
| Arch, Manjaro, EndeavourOS | `sudo pacman -U visor-desktop-<version>-1-x86_64.pkg.tar.zst` |

Packages pull in WebKitGTK, GTK, AppIndicator and `git`, plus `bubblewrap` for [sandboxed crons](/docs/using/agent-tools/#sandbox) on Ubuntu and Fedora. On Arch, install `bubblewrap` manually if needed:

```sh
sudo pacman -S bubblewrap
```

Packages aren't GPG-signed; verify downloads with the `.sha256` file.

## First launch

Open Visor from your app menu. The desktop app signs in automatically with your device key and opens the [setup page](/docs/install/first-launch/). Browsers (even on the same machine) require the password from step 1 of setup ([signing in](/docs/install/signing-in/)).

## Close and quit

Closing the window quits the desktop app while leaving the backend running for crons, Discord and remote devices. Relaunch from your app menu, or stop the backend from Settings, Background (**Stop Visor's backend**).

## Update and uninstall

Install newer packages with the same install command. To uninstall, stop the backend in Settings, Background, then run `sudo apt remove visor-desktop`, `sudo dnf remove visor-desktop` or `sudo pacman -R visor-desktop`. Delete `~/.config/visor` if you also want to remove your profile data ([where your data lives](/docs/install/data/)).

## Voice tools

Voice messages require `ffmpeg`, `whisper.cpp` and Piper, which the packages don't install ([voice](/docs/connect/voice/)).
