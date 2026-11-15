---
title: Install on Linux
description: Install the .deb, .rpm or Arch package on x86-64, and what the desktop app does on Linux.
---

Visor has packages for x86-64 Linux. Each one installs the desktop app, its own Bun and `visor` CLI, and the backend under `/opt`, and adds Visor to your app menu.

## Install

Download the package for your distro from the [latest release](https://github.com/ChadLefort/visor/releases/latest). Each file has a `.sha256` beside it. Check it with `sha256sum -c <file>.sha256`.

| Distro                     | Command                                                       |
| -------------------------- | ------------------------------------------------------------- |
| Ubuntu 24.04 or newer      | `sudo apt install ./visor-desktop_<version>_amd64.deb`        |
| Fedora 42 or newer         | `sudo dnf install ./visor-desktop-<version>-1.x86_64.rpm`     |
| Arch, Manjaro, EndeavourOS | `sudo pacman -U visor-desktop-<version>-1-x86_64.pkg.tar.zst` |

The package manager brings WebKitGTK, GTK, AppIndicator and `git` with it. On Ubuntu and Fedora it also brings bubblewrap, which [sandboxed crons](/docs/using/agent-tools/#sandbox) need. On Arch, install it yourself if you want them:

```sh
sudo pacman -S bubblewrap
```

Open Visor from your app menu. Linux has no Gatekeeper and no per-app permissions tied to a signature, so the macOS signing steps don't apply here. The packages aren't signed with a GPG key either. The `.sha256` is what ties a download to the release.

## First launch

The desktop app signs you in with this machine's device key and opens the [setup page](/docs/install/first-launch/). Browsers, including one on the same machine, sign in with a password, which you can set on setup's first step. See [signing in](/docs/install/signing-in/).

## Close and quit

Closing the window quits the desktop app, since Linux has no Dock to restore a hidden window. The backend keeps running, so crons, Discord and other devices still reach it. Open Visor again from the app menu. To stop the backend, use **Stop Visor's backend** in Settings, Background.

## Update and uninstall

Install the newer package with the same command. Your package manager replaces the old one. Remove it with your package manager: `sudo apt remove visor-desktop`, `sudo dnf remove visor-desktop` or `sudo pacman -R visor-desktop`. Stop the backend first, in Settings, Background. Your profile stays in `~/.config/visor` until you delete it. See [where your data lives](/docs/install/data/).

## Voice tools

Voice messages need ffmpeg, whisper.cpp and Piper, which the packages don't install. See [voice](/docs/connect/voice/).
