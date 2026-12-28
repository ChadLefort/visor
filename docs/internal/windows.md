# Windows

How the Windows app runs Visor in a WSL distro, and how to try and build it. The [install page](../../apps/site/src/content/docs/docs/install/windows.md) says what it does for people.

## The shape

```
Windows                                      WSL 2 distro
Visor.exe (Electrobun, WebView2)
  main process (Bun) -- wsl.exe -----------> sh scripts, tar, visor durable launch and stop
  hold: wsl.exe ... --exec sh -s hold -----> keeps the distro awake, and passes on
                                            what the backend asks of the app
  app window -- http://127.0.0.1:<port> ---> Visor's backend, from the Linux terminal build
```

Nothing of Visor's backend runs on Windows. The app installs the same `Visor-Terminal-<version>-linux-*.tar.gz` that people download by hand, into `~/.local/share/visor-windows/<version>-<hash>` in the distro. It shares `~/.config/visor`, and that profile's one backend, with any `visor` the person installed there.

The code is in `apps/app/desktop/windows/`:

| Directory  | What it owns                                                                        |
| ---------- | ----------------------------------------------------------------------------------- |
| `wsl/`     | The only code that runs `wsl.exe`, and everything done inside a distro              |
| `system/`  | The other Windows commands: permission, the restart, the firewall and Visor's ports |
| `setup/`   | The first-run screens and the state machine behind them (`flow.ts`)                 |
| `window/`  | The app window, tray, one Visor at a time, VS Code links and the saved choice       |
| `icon/`    | The `.ico` files, drawn again when the theme changes                                |
| `taskbar/` | The app's name and icon on its window, the taskbar, the Start menu and the desktop  |
| `update/`  | Getting a newer release and installing it once the app has quit                     |
| `package/` | What goes into the build: notices, the Linux builds' hashes, the WebView2 patch     |

Rules that aren't obvious from one file:

- Window code can't import the server. `window-bundle.test.ts` fails when it does, because parts of the server throw on Windows at import. The app also runs on the Bun in Electrobun's devkit, which is older than Visor's own.
- The window has no title bar, on Linux either. A preload in `src/desktop/window-controls/` draws the buttons over the page, so they are also there on an error page and on a linked Visor that is older than the app. The page leaves room for them in `window-controls.css`, and `e2e/window-controls.e2e.ts` opens the views that reach that corner.
- The setup window can install things, restart the PC and make a user. The app window shows a web page. They are two windows with separate tokens, so a page never gets setup's powers.
- What the app's page can't do on Windows (choose a folder, open popups, show the browser pane) is in `capabilities` in `window/page.ts`. Shared code asks for the ability, not for the platform.
- `wsl.exe` translates its messages. Read its codes and columns, never its sentences.
- Time waits with `performance.now()`. The distro's clock can jump by a minute, back and forth, and never compare a Windows time with a distro's.
- Nothing updates WSL without a press on a button, because that stops every running distro, Docker Desktop's too.
- On a mirrored network WSL shares its ports with Windows. A port with a connection on the Windows side, even one that has ended (`FIN_WAIT_2`, `TIME_WAIT`), can't be bound in a distro. WSL's own relay leaves such connections behind on 3141 when it switches from NAT, for up to two minutes, so `setup/flow.ts` waits for them after that restart. Restarting Visor on a network that is mirrored already leaves none.
- `visor durable launch` runs to its end even when setup is cancelled, because ending it early leaves the backend it started coming up. The app then stops that backend, unless `started` in the reply says it had joined one that already ran.

## Updating

The backend can't replace the Windows app, and the app installs the backend, so the app updates both. The backend only asks:

1. The hold makes a named pipe, `~/.local/share/visor-windows/.requests`, and prints what comes in. The backend opens it without waiting, which fails when no app reads it, and then says to open Visor on that PC.
2. On the word `update`, `update/release.ts` asks GitHub for the latest release. It downloads the silent installer and the matching Linux build and checks both against their `.sha256`.
3. The app stops the backend, which drains as it does for **Stop Visor**, and quits.
4. `update/install.ts` leaves a hidden PowerShell behind that waits until nothing runs from the app's folder, runs the installer and opens Visor. This is Electrobun's small installer, which gets the app itself from GitHub, so Visor is away for that download too. It puts the old app back when it fails, and `VISOR_UPDATE_FAILED` makes that one say so.
5. The new app finds its Linux build already downloaded, unpacks it and starts it.

When step 2 or 3 fails, the app writes the reason to `.update-failure` beside the pipe, and the backend shows it.

## The icon and the taskbar

Seen on Windows 11 26100. Microsoft documents only the first two:

- Without an identity on its window, the taskbar calls the app "Bun", and pinning it pins `bun.exe`, which doesn't open Visor. `taskbar/shell.ts` sets the window's `AppUserModel` properties, the id last, and gives the shortcuts the same id.
- The taskbar shows 24 pixels at 100%, and shrinks the 32 pixel icon it asks for. `window/native.ts` hands it one at 1.5 times a title bar's size instead. The tray asks for twice the pixels it shows, so it has its own `tray.ico`.
- A pinned button shows the shortcut's icon and remembers the picture by its path. It takes a new one only when the file keeps its name and `SHChangeNotify(SHCNE_ASSOCCHANGED)` with `SHCNF_FLUSH` comes before `SHUpdateImageW`. No other event did it.
- Someone who pins Visor from the Start menu before opening it once keeps the standard colors until they sign in again.

`packages/brand/src/icon/eye-icon.node.ts` draws the eye for these sizes, where every dot is a whole number of pixels. Smoothing it loses the dots.

## Electrobun's version and the patches

The Windows app uses the same Electrobun release as the Linux one, from [`hutch.config.ts`](../../apps/app/hutch.config.ts). What was read in its 2.0.6 source, and matters here:

- It starts WebView2 with `--disable-web-security`, with no setting to turn that off. Any page could then read any other site, and an artifact could read the page around it. `package/post-build.ts` blanks the switch in `libNativeWrapper.dll`, and fails the build unless it finds it exactly once.
- It passes texts to its native side by address and lets go of them, so Bun can free one before it's read. The app then can't open its window ("Failed to parse webview secret key byte"). `apps/app/desktop/electrobun/kept-text.ts` keeps them until the call is over, on macOS and Linux too. Electrobun fixed it for 2.0.9, and the build stops with a message once the step isn't needed.
- Clicking a notification does nothing, and WebView2's requests for a new window aren't handled.
- `hutch build` can't make a Windows app on another system.

On a new Electrobun release, look for a setting that replaces the patch, and delete `package/web-security.ts` and its step in `post-build.ts` when there is one. Then check question 1 [below](#not-yet-seen-on-windows) again.

## Without a Windows PC

Everything under `wsl/` takes the program to run, so a stand-in for `wsl.exe` works on a Mac or Linux:

- Tests use `wsl/stand-in.fixture.ts`, a distro made of a temporary home and the machine's own `sh`, `tar` and `cat`, and `wsl/real-wsl.fixture.ts`, which holds what a real `wsl.exe` printed. Some need Unix sockets and `/bin/sh`, so Linux and macOS run them and the Windows jobs don't.
- To run the real Linux side, write a script that answers `--list` and `--version` like `wsl.exe` and passes what follows `--exec` to a Lima VM, then name it with `--wsl`.

`bun run windows:try` runs the WSL side with no window, on Windows or against a stand-in. Run it with nothing after it for its help.

```sh
bun run windows:try state
bun run windows:try start --build linux-build.json --downloads <folder> --stop
```

`linux-build.json` is `{"version":"0.1.1","sha256":{"x64":"...","arm64":"..."}}`, with the hashes from the release's `.sha256` files. `start` uses a tarball already in the downloads folder when its hash fits.

## Building it

`bun run desktop:windows` builds the app, only on Windows x64. It needs both Linux terminal builds of this version in `apps/app/desktop-release`, because the app carries their SHA-256 and refuses any other build. `bun run --cwd apps/app terminal:package --release linux-arm64 linux-x64` packs them on a Mac or Linux. It writes these beside them, each with its `.sha256`:

- `Visor-<version>-windows-x64.zip` is Electrobun's zip with another name. `Visor-Setup.exe` in it reads a hidden folder beside it, and waits for a click on **Close**.
- `Visor-<version>-windows-x64-silent.exe` installs with no window, for scripts and WinGet. It is the `headless-installer.exe` of Electrobun 2.0.8, which 2.0.6 doesn't have. `package/silent-installer.ts` downloads it by its SHA-256 and writes our settings into the space it leaves for them.
- `stable-win-x64-update.json` and `stable-win-x64-Visor.tar.zst` are what the silent installer downloads from the release. It asks for the first by exactly that name, and refuses an app whose `version.json` names another address than its own settings, so `electrobun.config.ts` sets `release.baseUrl`.

- **A release.** Build it on a Windows PC from [the release's own Linux builds](testing.md#ci-and-releases). The `windows` job in [`release.yml`](../../.github/workflows/release.yml) does the same on GitHub.
- **A build to try.** [`windows.yml`](../../.github/workflows/windows.yml) builds any branch when someone starts it by hand, and keeps the app and its Linux builds as downloads for a week. GitHub offers it once `main` has the file.

A build that isn't released can't download its Linux build, or finds a different one under that version. Put `Visor-Terminal-<version>-linux-x64.tar.gz` from the same run into `%LOCALAPPDATA%\dev.visor.desktop\stable\downloads` before opening the app. The app leaves a file it didn't download there, so it also does for a second distro.

The files aren't signed. Electrobun's Windows signing is experimental, and Visor has no certificate.

## Not yet seen on Windows

A clean Windows 11 VM without WSL went from Setup to a signed-in Visor, through the restart, Ubuntu and its Linux user. Web security is on in the app's page, a second Visor brings back the first one's window, Setup refuses while Visor runs, and links opened with Ctrl, Shift or the middle button stay in the same window, or in the default browser when they lead to another site. Try the rest, and take out what's settled:

1. The distro stays awake for 10 minutes with the window closed, chats keep streaming, and notifications arrive.
2. No console windows flash at start, during setup or on stop.
3. The tray works with both mouse buttons and comes back after Explorer restarts.
4. Cancelling setup, or killing the app, during the download and the copy leaves nothing running in the distro.
5. What `wsl.exe` prints with virtualization off, and with a distro still on WSL 1.
6. Setup updates a stopped Visor.
7. Switching between two distros.
8. A project and a file at its line open in VS Code.
9. A shared Visor's own certificate gives a page that can be passed.
10. The phone steps on the install page, with mirrored networking.
