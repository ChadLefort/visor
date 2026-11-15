---
title: Run from source
description: Build Visor from a checkout, run it in a browser, install the Mac app you built, or run it as an always-on service.
---

You can run Visor from a clone of its repository instead of a release. This is how you run it on a headless server, try a branch, or build the Mac app yourself.

## Before you start

Visor needs Bun's canary build until Bun 1.4.4 ships. Install [Bun](https://bun.sh), then:

```sh
bun upgrade --canary
```

You also need `git`. On Linux, a checkout runs in your browser. `desktop:install` below builds the desktop app on a Mac only, so for the Linux desktop app use the [packages](/docs/install/linux/).

## Build and run

On Linux, a browser always signs in with a password, so create the owner account first. After cloning, run `bun run setup` ([below](#set-up-a-machine)) before `bun run dev`. Leave out `--open`, which only works on macOS.

```sh
git clone https://github.com/ChadLefort/visor.git
cd visor
bun install --frozen-lockfile
bun run cli:build
bun run dev --open
```

`cli:build` builds the `visor` CLI that Visor uses to prepare worktrees and start dev servers. Visor always runs the copy it built, never one found on your PATH, so rebuild it after you pull changes to it.

`bun run dev` serves Visor at http://127.0.0.1:3141. In its terminal, type `r` and Enter to reload the backend.

- On macOS, `--open` opens that address and signs in with this Mac's device key.
- On Linux, open the address and sign in with the username and password setup asked for.

The first visit opens the [setup page](/docs/install/first-launch/).

`bun run dev` won't share a backend that's already running, such as the desktop app's or one from `bun run backend:start`, since that would serve old code. Stop it first with `bun run backend:stop`.

## Set up a machine

`bun run setup` gets a checkout ready to run for real. It's safe to run again.

```sh
bun run setup
```

Setup installs dependencies, builds the app and the CLI, creates your private profile in `~/.config/visor`, and installs the [voice tools](/docs/connect/voice/) where it can. It uses Homebrew when you have it, otherwise `apt-get` on Ubuntu, which asks for your password. Elsewhere it says what to install. For a new profile it asks for the owner password other devices sign in with: a username, display name, email (stored locally, never sent) and a password of 12 to 128 characters. For a profile copied from another machine, it stops the backend, backs up the database and asks you to trust this machine as the owner's device.

| Option            | What it does                                                        |
| ----------------- | ------------------------------------------------------------------- |
| `--service`       | Installs Visor as a service that starts at boot and shares over LAN |
| `--hostname NAME` | The name the service shares under, like `visor.local`               |
| `--no-start`      | Installs the service without starting it                            |
| `--no-voice`      | Skips the voice tools                                               |

Without `--service`, start the backend yourself:

```sh
bun run backend:start
bun run backend:status
bun run backend:stop      # drains running work before exiting
```

Closing the browser or the desktop app doesn't stop the backend. See [machines and services](/docs/settings/machines/) for the service, logs and password recovery.

## Build the Mac app

On a Mac with Apple silicon, you can build and install the desktop app from your checkout:

```sh
bun run backend:stop
bun run desktop:install
bun run desktop:open
```

The app it installs carries the general `visor` CLI, whatever `cli:build` last built here. To have it run a `visor` of your own, see [using your own visor](/docs/settings/cli/#using-your-own-visor).

Stop the backend and quit Visor before installing over an existing copy. The installer builds the app, starts the new copy once on a throwaway profile to check it answers, and only then replaces `/Applications/Visor.app`. See [the desktop app](/docs/settings/desktop/).

### Keep macOS permissions across builds

macOS ties a permission like Accessibility, Full Disk Access or the microphone to the app's signature. Without any setup, `desktop:install` signs the app ad hoc. An ad hoc signature names the exact build, so every build looks like a new app and macOS asks for its permissions again. The installer says so when it starts.

To stop that, make a signing identity on this Mac once:

```sh
bun run desktop:signing
```

It creates a self-signed code-signing certificate called Visor Local Signing, valid for ten years, in a keychain file of its own in `~/Library/Application Support/Visor Local Signing`. From then on, `desktop:install` signs every part of the app it signed ad hoc with that certificate, and keeps their identifiers. macOS then sees the app's identifier plus this certificate, which stay the same for every build. You grant each permission once more after the next install, and then not again on this Mac. Each Mac makes its own identity. Permissions are per Mac, so there's nothing to copy.

- `bun run desktop:signing show` prints the certificate's SHA-1 fingerprint and expiry. `codesign -d -r- /Applications/Visor.app` shows the same fingerprint as `certificate leaf`, and `codesign -dv --verbose=2 /Applications/Visor.app` shows `Authority=Visor Local Signing`.
- `bun run desktop:signing remove` deletes it. Later installs are signed ad hoc again.

If the identity is there but can't sign, because its keychain is missing or locked or the certificate has expired, the install stops and says so, rather than signing ad hoc and quietly resetting your permissions. Removing it and running `bun run desktop:signing` again fixes any of those, after which macOS asks for the permissions once more. `VISOR_SIGN_IDENTITY`, which picks the Developer ID for a release, doesn't apply to `desktop:install`.

The keychain stays off your keychain search list, so it doesn't show up in Keychain Access or change your login keychain. The installer unlocks it itself and hands it to `codesign` by path, which works over SSH too, where the login keychain is locked and no dialog can be answered. That's why its password is a random one kept in a file beside it, readable only by your account. Anything running as you can read that file and sign with the certificate. Nobody else trusts this certificate, so it can't get code past Gatekeeper, onto another Mac or into anything that checks for Apple's Developer ID. What it can do is sign code that macOS on this Mac treats as the same Visor, with the permissions you granted Visor. That's true of any signing set up on a Mac for local builds, so treat that folder as you would an SSH key.

It's not Apple's Developer ID and doesn't notarize anything. See [how the Mac app is signed](/docs/install/macos/#how-the-mac-app-is-signed).

## Try it with demo data

```sh
bun run dev:demo
```

The demo runs on port 3142 with fixture tickets, chats and pull requests at a fixed date and time. It uses no real model, GitHub or Jira account, so it's a safe way to look around. Add `-- --fresh` to see the setup page on a fresh profile.

## Update

```sh
git pull
bun run setup
```

Then restart the backend. If you built the Mac app, run `bun run desktop:install` again. Without a [local signing identity](#keep-macos-permissions-across-builds), macOS asks for Visor's permissions again after that.
