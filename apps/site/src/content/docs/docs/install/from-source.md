---
title: Run from source
description: Build Visor from a checkout, run it in a browser, install the Mac app you built, or run it as an always-on service.
---

Run Visor from a Git checkout to test a branch, to change it, or to build the Mac app yourself. For a server without a screen, [Visor for the terminal](/docs/install/terminal/) needs no build.

## Before you start

Install `git` and [Bun](https://bun.sh) 1.5.0 or later. To update an older Bun:

```sh
bun upgrade
```

On Linux, a checkout runs in the browser; `desktop:install` builds the macOS app only (for the Linux desktop app, use the [packages](/docs/install/linux/)).

## Build and run

On Linux, browsers always require a password, so run `bun run setup` ([below](#set-up-a-machine)) first and omit `--open` (macOS only):

```sh
git clone https://github.com/ChadLefort/visor.git
cd visor
bun install --frozen-lockfile
bun run cli:build
bun run dev --open
```

`cli:build` builds the `visor` CLI for worktrees and dev servers. Visor always runs its checkout's build, never a copy on PATH, so rebuild after pulling CLI changes.

`bun run dev` listens at `http://127.0.0.1:3141` (press `r` + Enter in its terminal to reload the backend). Stop any existing backend (`bun run backend:stop`) first so `bun run dev` doesn't collide with it.

- On macOS, `--open` launches the browser signed in with your Mac's device key.
- On Linux, open `http://127.0.0.1:3141` and sign in with the account created by `bun run setup`.

The first visit opens the [setup page](/docs/install/first-launch/).

## Set up a machine

`bun run setup` prepares a checkout for regular use and is safe to re-run:

```sh
bun run setup
```

It installs dependencies, builds the app and CLI, creates `~/.config/visor`, and installs [voice tools](/docs/connect/voice/) via Homebrew or `apt-get` where available. For a new profile, it creates an owner account (username, display name, local-only email and 12 to 128 character password). For a profile copied from another machine, it stops the backend, backs up the database and prompts to trust this machine.

| Option            | What it does                                                                                    |
| ----------------- | ----------------------------------------------------------------------------------------------- |
| `--service`       | Installs Visor as a service that shares over LAN and starts at login on a Mac, at boot on Linux |
| `--hostname NAME` | The name the service shares under, like `visor-server.local`                                    |
| `--no-start`      | Installs the service without starting it                                                        |
| `--no-voice`      | Skips the voice tools                                                                           |

Without `--service`, control the backend manually:

```sh
bun run backend:start
bun run backend:status
bun run backend:stop      # drains running work before exiting
```

Closing the browser or desktop app leaves the backend running. See [machines and services](/docs/settings/machines/) for service setup, logs and password resets.

## Build the Mac app

You can build two Mac apps on Apple silicon: Visor, the one in the download, and Visor Web, an older one that shows the web app. They can be installed side by side.

### The app in the download

```sh
bun run mac:release --local-signing
```

This needs Xcode 27, Zig 0.17.1 (`brew install zig`) and [uv](https://docs.astral.sh/uv/). It writes a DMG with `Visor.app` to `apps/app/desktop-release`.

### The web-based app

```sh
bun run backend:stop
bun run desktop:install
bun run desktop:open
```

This installs `Visor Web.app` beside `Visor.app`. Both use the same backend: the app you open first starts it, and the other joins. Before reinstalling, quit Visor Web and stop the backend if Visor Web started it. `desktop:install` bundles the `visor` CLI from `cli:build` (or use [your own visor](/docs/settings/cli/#using-your-own-visor)), smoke-tests the build on a temporary profile, then replaces `/Applications/Visor Web.app`. If an older build left the web-based app at `/Applications/Visor.app`, move it away yourself. See [the desktop app](/docs/settings/desktop/).

### Keep macOS permissions across builds

By default, `desktop:install` and `mac:release --local-signing` sign builds ad hoc, so macOS treats each rebuild as a new app and re-prompts for Accessibility, Full Disk Access and Microphone permissions. Create a local signing identity once to avoid this:

```sh
bun run desktop:signing
```

This creates a 10-year self-signed certificate (`Visor Local Signing`) in a dedicated keychain under `~/Library/Application Support/Visor Local Signing`. Later runs of either command sign with it, keeping app identifiers stable so you grant permissions only once more per Mac.

- `bun run desktop:signing show` prints the SHA-1 fingerprint and expiry (matching `codesign -d -r- /Applications/Visor.app` and `Authority=Visor Local Signing` in `codesign -dv --verbose=2 /Applications/Visor.app`).
- `bun run desktop:signing remove` deletes it and returns to ad hoc signing.

If the keychain is missing, locked or expired, both commands fail instead of silently falling back to ad hoc signing; remove and recreate the identity to recover. `VISOR_SIGN_IDENTITY` (used for Developer ID releases) doesn't apply to either.

The dedicated keychain stays off your search list. Its random unlock password sits beside it, readable only by your user, so builds work over SSH without GUI prompts. Protect that directory like an SSH key, because any process running as your user can sign with it and inherit Visor's local permissions on this Mac. Signing with it doesn't get an app past Gatekeeper or let it run on other Macs. This is not an Apple Developer ID and doesn't notarize builds ([how the Mac app is signed](/docs/install/macos/#how-the-mac-app-is-signed)).

## Try it with demo data

```sh
bun run dev:demo
```

Runs on port 3142 with fixture tickets, chats and PRs using no real model, GitHub or Jira accounts. Pass `-- --fresh` to preview first-run setup.

## Update

```sh
git pull
bun run setup
```

Restart the backend afterward, and build the Mac app again if you use one you built (without a [local signing identity](#keep-macos-permissions-across-builds), macOS will re-prompt for permissions).
