---
title: Install on macOS
description: Download the DMG for Apple silicon, check it, open it past Gatekeeper, and know how it's signed and what quitting does.
---

Visor's Mac app runs on Apple silicon. It carries its own Bun, its own `visor` CLI and the backend that runs your conversations, so you don't need a checkout or any developer tools beyond `git`. If `git --version` in Terminal asks you to install the command line developer tools, accept, or run `xcode-select --install`.

## Install

1. Download `Visor-<version>.dmg` from the [latest release](https://github.com/ChadLefort/visor/releases/latest), or with the download button on [visor.chadlefort.com](https://visor.chadlefort.com).
2. [Check the download](#check-the-download).
3. Open the DMG and drag Visor to Applications.
4. Open Visor from Applications. The first time, macOS blocks it until you allow it. See below.

### Open it the first time

Visor's downloads aren't signed with an Apple Developer ID or notarized. The project doesn't pay for a Developer ID, so Apple hasn't scanned the build. Gatekeeper blocks any app like that the first time, with a message that Apple could not verify Visor is free of malware.

On macOS Sequoia 15 and later:

1. Open Visor once. When macOS says Visor wasn't opened, choose **Done**, not **Move to Trash**.
2. Open System Settings, Privacy & Security, and scroll down to Security, where it says Visor was blocked.
3. Choose **Open Anyway** there. Apple keeps the button for about an hour after you try to open the app.
4. If macOS asks once more whether to open Visor, choose **Open Anyway**.
5. Enter your login password, or use Touch ID, and choose **OK**. Visor opens.

On macOS Sonoma 14 and earlier, the same steps work, and so does Control-clicking Visor in Applications, choosing **Open**, then **Open** again. From Sequoia on, [Control-click no longer gets past Gatekeeper](https://developer.apple.com/news/?id=saqachfa). Apple describes the steps in [open a Mac app from an unknown developer](https://support.apple.com/guide/mac-help/open-a-mac-app-from-an-unknown-developer-mh40616/mac).

macOS remembers the choice, so later launches open normally.

If macOS says Visor is damaged and can't be opened, or you'd rather use Terminal, remove the quarantine flag your browser put on the download:

```sh
xattr -dr com.apple.quarantine /Applications/Visor.app
```

Gatekeeper only checks files that carry that flag, so this lets this one copy of Visor open without the check. Do it only for a copy you've [checked](#check-the-download).

Don't turn Gatekeeper off for the whole Mac (`spctl --master-disable`). That stops the check for every app you download from then on, not just Visor.

### Check the download

Each release lists a `.sha256` file beside the DMG. Download both into one folder and run:

```sh
shasum -a 256 -c Visor-<version>.dmg.sha256
```

It prints `OK` when the DMG matches what was published. The checksum comes from the same release page, so it catches a broken or swapped download, not a release page someone else controls. If you'd rather not trust a downloaded binary at all, [build Visor from source](/docs/install/from-source/#build-the-mac-app).

### How the Mac app is signed

Run `codesign -dv --verbose=2 /Applications/Visor.app` to see which of these you have, and `spctl -a -vv /Applications/Visor.app` to see what Gatekeeper makes of it.

- **A download.** The release script signs with a Developer ID, then notarizes and staples the app, only when it's given one. Today's releases are built without one, so they're signed ad hoc. For those, `codesign` prints `Signature=adhoc` and `spctl` says `rejected`. A notarized download would show `Authority=Developer ID Application` from `codesign`, and `accepted` with `source=Notarized Developer ID` from `spctl`. An ad hoc signature names nobody and anyone can make one, so it says nothing about who built your copy. The [checksum](#check-the-download) is what ties it to the release.
- **Built from source.** Signed ad hoc the same way, unless you set up a [local signing identity](/docs/install/from-source/#keep-macos-permissions-across-builds). Then it's signed with a certificate made on your Mac, which nobody else trusts.

### Permissions after an update

macOS ties a permission like Accessibility or Full Disk Access to the app's signature. An ad hoc signature names the exact build, so each new version of Visor looks like a new app, and macOS asks for its permissions again after every update. Downloads have no way around that yet. Builds from source keep them with a [local signing identity](/docs/install/from-source/#keep-macos-permissions-across-builds).

## First launch

The first window plays a short intro and opens the [setup page](/docs/install/first-launch/). The Mac app signs you in with this Mac's device key, so there's no password to type. See [signing in](/docs/install/signing-in/) for how that works and when you need a password.

During setup's Tools step, Visor shows a **macOS permissions** section. Each row explains what Visor needs and opens its System Settings pane. You can come back to it later in Settings, macOS permissions. See [macOS permissions](/docs/settings/desktop/#macos-permissions).

## Close and quit

The close button or ⌘W hides the window. Visor keeps running and notifications still arrive; click the Dock icon to bring it back. ⌘Q quits the app.

Quitting the app doesn't stop the backend. Crons, Discord and your other devices can still reach it. To stop it, choose **Stop Backend** from the Visor menu, or **Stop Visor's backend** in Settings, Background. To start Visor when you log in, turn on **Start Visor when you log in** in the same place.

## Update

Stop Visor's backend and quit Visor, then download the new DMG and drag Visor to Applications again, replacing the old copy. Gatekeeper treats the new download as an app it hasn't seen, so [open it the first time](#open-it-the-first-time) again. macOS then [asks for Visor's permissions again](#permissions-after-an-update). If a switch in System Settings looks on but doesn't work, remove Visor with **−** and add it again.

## Uninstall

Stop the backend, quit Visor and delete `/Applications/Visor.app`. Your profile stays in `~/.config/visor`. Delete it too to remove your conversations, settings and saved connector secrets. See [where your data lives](/docs/install/data/). In Keychain Access, search for `dev.visor.desktop` and delete the copy of your shell environment Visor kept there.
