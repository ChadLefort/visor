---
title: Install on macOS
description: Download the DMG for Apple silicon, check it, and know how it's signed and what quitting does.
---

Visor for macOS needs macOS 27 or newer on Apple silicon, and bundles its own Bun, `visor` CLI and backend. For an older macOS, use [Visor for the terminal](/docs/install/terminal/). You only need `git` (run `xcode-select --install` if `git --version` prompts for Xcode Command Line Tools).

![The Mac app with a ticket's conversation on the left and the page it's changing in the browser on the right](../../../../media/app/pick-one-dark.webp)

## Install

1. Download `Visor-<version>.dmg` from the [latest release](https://github.com/ChadLefort/visor/releases/latest) or [visor.chadlefort.com](https://visor.chadlefort.com).
2. [Check the download](#check-the-download).
3. Open the DMG and drag Visor to Applications.
4. Open Visor from Applications and click **Open** on macOS's first-launch prompt.

### Install with Homebrew

```sh
brew install --cask chadlefort/visor/visor
```

Homebrew adds the `chadlefort/visor` tap, verifies the release checksum and installs Visor to Applications.

### Check the download

Download the `.sha256` file alongside the DMG and run:

```sh
shasum -a 256 -c Visor-<version>.dmg.sha256
```

`OK` confirms the DMG matches the release checksum (guarding against corrupt or tampered downloads, though not a compromised release page). To skip downloaded binaries altogether, [build the same app from source](/docs/install/from-source/#build-the-mac-app).

### How the Mac app is signed

Inspect the signature with `codesign -dv --verbose=2 /Applications/Visor.app` and Gatekeeper status with `spctl -a -vv /Applications/Visor.app`:

- **Release downloads.** Signed with Visor's Apple Developer ID, notarized and stapled for offline Gatekeeper checks (`Authority=Developer ID Application`, `accepted` with `source=Notarized Developer ID`). Because every release shares the same Developer ID, macOS permissions carry over across updates.
- **Source builds.** Signed ad hoc by default (resetting permissions on each rebuild), unless you configure a [local signing identity](/docs/install/from-source/#keep-macos-permissions-across-builds).

## First launch

Visor signs in automatically with your Mac's device key and opens the [setup page](/docs/install/first-launch/) ([signing in](/docs/install/signing-in/)). Setup's **Permissions** step lists the macOS permissions Visor can use, with a button to the System Settings pane of each one that isn't on yet. Turn on what you'll use. [Panes and tabs](/docs/using/panes/) covers the window. The same list stays in Settings, Permissions ([macOS permissions](/docs/settings/desktop/#macos-permissions)).

## Close and quit

Closing the window (⌘W) hides it while Visor and notifications keep running; click the Dock icon to restore it. Pressing ⌘Q quits the window while leaving the backend running for crons, Discord and remote devices.

To stop the backend, choose **Stop Backend** from the Visor menu. To start Visor when you log in, turn on **Launch Visor at login** in Settings, General.

## Update

When a newer version is out, Settings, Advanced and **About Visor** in the Visor menu say so, with a link to its release notes ([new versions](/docs/settings/settings/#new-versions)).

If you installed Visor with Homebrew, press **Update** in Settings, Advanced. Visor upgrades itself, and then asks you to press **Reopen Visor**, because the open window is still the old version.

If you installed the DMG, stop the backend, quit Visor and replace `/Applications/Visor.app` with the one from the new DMG. macOS permissions stay intact either way.

## Uninstall

Stop the backend, quit Visor and remove `/Applications/Visor.app` (or run `brew uninstall --cask visor`). Delete `~/.config/visor` to remove conversations, settings and connector secrets, or run `brew uninstall --zap --cask visor` to also remove the app's own files, such as its browser profile in `~/Library/Application Support/dev.visor.native` ([where your data lives](/docs/install/data/)). Delete the `visor.native` items in Keychain Access to clear the app's saved sign-ins.

None of that removes your [backups](/docs/install/data/#backups) in `~/.visor-backups`, which hold copies of your chats, connector secrets and model sign-ins. The model sign-ins themselves are in `~/.pi/agent/auth.json`, which Pi uses too. If you clicked **Use in Terminal and add its skill**, also delete the `~/.local/bin/visor` link and, if you don't want it, `~/.agents/skills/visor-cli`.
