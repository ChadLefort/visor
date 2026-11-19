---
title: Install on macOS
description: Download the DMG for Apple silicon, check it, and know how it's signed and what quitting does.
---

Visor's Mac app runs on Apple silicon. It carries its own Bun, its own `visor` CLI and the backend that runs your conversations, so you don't need a checkout or any developer tools beyond `git`. If `git --version` in Terminal asks you to install the command line developer tools, accept, or run `xcode-select --install`.

## Install

1. Download `Visor-<version>.dmg` from the [latest release](https://github.com/ChadLefort/visor/releases/latest), or with the download button on [visor.chadlefort.com](https://visor.chadlefort.com).
2. [Check the download](#check-the-download).
3. Open the DMG and drag Visor to Applications.
4. Open Visor from Applications. The first time, macOS asks whether to open an app downloaded from the internet. Choose **Open**.

### Install with Homebrew

```sh
brew install --cask chadlefort/visor/visor
```

Homebrew adds the `chadlefort/visor` tap, checks the DMG against the release's checksum, and puts Visor in Applications. Then open it as in step 4.

### Check the download

Each release lists a `.sha256` file beside the DMG. Download both into one folder and run:

```sh
shasum -a 256 -c Visor-<version>.dmg.sha256
```

It prints `OK` when the DMG matches what was published. The checksum comes from the same release page, so it catches a broken or swapped download, not a release page someone else controls. If you'd rather not trust a downloaded binary at all, [build Visor from source](/docs/install/from-source/#build-the-mac-app).

### How the Mac app is signed

Run `codesign -dv --verbose=2 /Applications/Visor.app` to see which of these you have, and `spctl -a -vv /Applications/Visor.app` to see what Gatekeeper makes of it.

- **A download.** Signed with Visor's Apple Developer ID and notarized. Apple scanned the build before it was published, and the release staples Apple's approval to the app, so Gatekeeper can check it offline. `codesign` shows `Authority=Developer ID Application`, and `spctl` says `accepted` with `source=Notarized Developer ID`.
- **Built from source.** Signed ad hoc, unless you set up a [local signing identity](/docs/install/from-source/#keep-macos-permissions-across-builds). Then it's signed with a certificate made on your Mac, which nobody else trusts.

macOS ties a permission like Accessibility or Full Disk Access to the app's signature. Every release is signed with the same Developer ID, so a downloaded update keeps the permissions you gave Visor. An ad hoc signature names the exact build, so a build from source asks for them again each time, unless it has a local signing identity.

## First launch

The first window plays a short intro and opens the [setup page](/docs/install/first-launch/). The Mac app signs you in with this Mac's device key, so there's no password to type. See [signing in](/docs/install/signing-in/) for how that works and when you need a password.

Setup doesn't ask for macOS permissions. macOS asks the first time a feature needs one, and Settings, macOS permissions lists each with the System Settings pane where you allow it. See [macOS permissions](/docs/settings/desktop/#macos-permissions).

## Close and quit

The close button or ⌘W hides the window. Visor keeps running and notifications still arrive; click the Dock icon to bring it back. ⌘Q quits the app.

Quitting the app doesn't stop the backend. Crons, Discord and your other devices can still reach it. To stop it, choose **Stop Backend** from the Visor menu, or **Stop Visor's backend** in Settings, Background. To start Visor when you log in, turn on **Start Visor when you log in** in the same place.

## Update

Stop Visor's backend and quit Visor, then download the new DMG and drag Visor to Applications again, replacing the old copy. With Homebrew, run `brew upgrade --cask visor` instead. Visor keeps its macOS permissions.

## Uninstall

Stop the backend, quit Visor and delete `/Applications/Visor.app`, or run `brew uninstall --cask visor`. Your profile stays in `~/.config/visor`. Delete it too to remove your conversations, settings and saved connector secrets. With Homebrew, `brew uninstall --zap --cask visor` deletes it for you, along with the app's browser data in `~/Library/Application Support/dev.visor.desktop`. See [where your data lives](/docs/install/data/). In Keychain Access, search for `dev.visor.desktop` and delete the copy of your shell environment Visor kept there.
