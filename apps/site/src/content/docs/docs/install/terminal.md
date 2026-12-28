---
title: Install for the terminal
description: Visor without the desktop app, for a terminal on macOS or Linux, or for a server without a screen.
---

This download is Visor without the desktop app: one folder with the `visor` CLI, the backend and their own Bun. It also serves the web app, so it suits a server without a screen.

You need `git`, and an Apple silicon Mac or a Linux machine with glibc, such as Ubuntu, Debian, Fedora or Arch. On Windows, install it inside a WSL distro and follow the Linux steps there. The [Windows app](/docs/install/windows/) puts its own copy in the distro, so with that you don't need this download.

## Install with Homebrew

```sh
brew install --cask chadlefort/visor/visor-cli
```

This works on a Mac and on Linux. Homebrew checks the download against the release and puts `visor` on your PATH. Then [start it](#start-it).

## Install by hand

Download the file for your computer and its `.sha256` from the [latest release](https://github.com/ChadLefort/visor/releases/latest):

| Computer          | File                                          |
| ----------------- | --------------------------------------------- |
| Apple silicon Mac | `Visor-Terminal-<version>-macos-arm64.tar.gz` |
| Linux on x86-64   | `Visor-Terminal-<version>-linux-x64.tar.gz`   |
| Linux on arm64    | `Visor-Terminal-<version>-linux-arm64.tar.gz` |

Then check it, unpack it and put `visor` on your PATH:

```sh
shasum -a 256 -c Visor-Terminal-*.tar.gz.sha256
mkdir -p ~/.local/share ~/.local/bin
tar -xzf Visor-Terminal-*.tar.gz -C ~/.local/share
ln -s ~/.local/share/visor/visor ~/.local/bin/visor
```

If your shell doesn't find `visor`, add `export PATH="$HOME/.local/bin:$PATH"` to `~/.zshrc` (or `~/.bashrc`) and open a new terminal ([put it on your PATH](/docs/settings/cli/#put-it-on-your-path)).

To teach your agents the command, run `visor skill setup visor-cli`, which copies that skill into `~/.agents/skills`.

On Linux, `sha256sum -c` does the same check. The Mac download is signed with Visor's Apple Developer ID and notarized.

## Start it

```sh
visor durable start
visor
```

`visor durable start` starts the backend, which keeps running after you close the terminal. `visor` opens the [terminal UI](/docs/settings/cli/#terminal-ui), and `visor chat` a chat about the folder you're in. To start the backend whenever you log in, run `visor durable at-login on`. On a Mac, the first login after you install or upgrade with Homebrew asks if you want to open Visor. The backend starts once you click **Open**. On a Linux server, also run `loginctl enable-linger` once, so it starts without a login and keeps running after you log out.

## Icons

Visor's icons come from a [Nerd Font](https://www.nerdfonts.com), version 3.5.1 or later. With any other font, some or all of them show as boxes or question marks.

In Apple's Terminal, setup sees this and offers **Use JetBrains Mono**. It copies JetBrains Mono Nerd Font, which comes with Visor, into `~/Library/Fonts` and switches the Terminal profile you're using to it. Your text size stays the same.

In iTerm2, a Linux terminal or an editor's terminal, install a Nerd Font and pick it in that terminal's settings. For WSL, install it in Windows, not in the distro. On a Mac, Homebrew has one:

```sh
brew install --cask font-jetbrains-mono-nerd-font
```

Over SSH, the font that counts is the one in the terminal in front of you. Ghostty and WezTerm have a Nerd Font built in.

## Sign in to a model

Chats need a [model provider](/docs/connect/models/). On a new profile, `visor` opens setup, where you set a password and sign in to a model ([setup in the terminal](/docs/install/first-launch/#in-the-terminal)). That works over SSH too.

To open the web app of a server, forward the port with `ssh -L 3141:127.0.0.1:3141 <server>` and go to `http://127.0.0.1:3141`, or [share it on your network](/docs/install/signing-in/#reach-visor-from-your-phone) with `visor durable share`.

## Beside the desktop app

Both use the same profile, `~/.config/visor`, and one backend at a time. Whichever starts first runs it, and the other connects to it, so you see the same chats in both. To switch, run `visor durable stop` and start the other one.

The device pane, for iOS simulators and Android emulators, comes only with the desktop app.

## Update

When a newer version is out, `visor durable status` says so, with a link to its release notes, and so does Settings, Advanced in the web app ([new versions](/docs/settings/settings/#new-versions)). Press **Update** there, and Visor gets the new version itself, also when it came from Homebrew. It needs to be allowed to write to the folder that holds `visor`.

To update by hand, download the new file and replace what's in the folder:

```sh
visor durable stop
rm -rf ~/.local/share/visor/{apps,bin,node_modules,packages}
tar -xzf Visor-Terminal-*.tar.gz -C ~/.local/share
visor durable start
```

Your chats and settings are in the profile, so they stay. Leave `pi-sessions` in the folder if it's there. It holds the chats you forked to Pi.

With Homebrew:

```sh
brew upgrade --cask visor-cli
visor durable start
```

The old version keeps running until `visor durable start` replaces it.

## Uninstall

```sh
visor durable at-login off
visor durable stop
rm -rf ~/.local/share/visor ~/.local/bin/visor
```

With Homebrew, run `brew uninstall --cask visor-cli` in place of the last line.

Delete `~/.config/visor` too if you want to remove your chats and settings ([where your data lives](/docs/install/data/)). [Backups](/docs/install/data/#backups) in `~/.visor-backups` hold copies of them and your model sign-ins, and the sign-ins themselves are in `~/.pi/agent/auth.json`, which Pi uses too.
