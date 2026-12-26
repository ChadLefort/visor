# Windows

How the Windows app runs Visor in a WSL distro, and how to try and build it. The [install page](../../apps/site/src/content/docs/docs/install/windows.md) says what it does for people.

## The shape

```
Windows                                      WSL 2 distro
Visor.exe (Electrobun, WebView2)
  main process (Bun) -- wsl.exe -----------> sh scripts, tar, visor durable launch and stop
  hold: wsl.exe ... --exec cat ------------> keeps the distro awake
  app window -- http://127.0.0.1:<port> ---> Visor's backend, from the Linux terminal build
```

Nothing of Visor's backend runs on Windows. The app installs the same `Visor-Terminal-<version>-linux-*.tar.gz` that people download by hand, into `~/.local/share/visor-windows/<version>-<hash>` in the distro. It shares `~/.config/visor`, and that profile's one backend, with any `visor` the person installed there.

The code is in `apps/app/desktop/windows/`:

| Directory  | What it owns                                                                            |
| ---------- | --------------------------------------------------------------------------------------- |
| `wsl/`     | The only code that runs `wsl.exe`, and everything done inside a distro                  |
| `system/`  | The other Windows commands: asking for permission, opening after a restart, the restart |
| `setup/`   | The first-run screens and the state machine behind them (`flow.ts`)                     |
| `window/`  | The app window, tray, one Visor at a time, VS Code links and the saved choice           |
| `package/` | What goes into the build: icon, notices, the Linux builds' hashes, the WebView2 patch   |

Rules that aren't obvious from one file:

- Window code can't import the server. `window-bundle.test.ts` fails when it does, because parts of the server throw on Windows at import. The app also runs on the Bun in Electrobun's devkit, which is older than Visor's own.
- The setup window can install things, restart the PC and make a user. The app window shows a web page. They are two windows with separate tokens, so a page never gets setup's powers.
- What the app's page can't do on Windows (choose a folder, open popups, show the browser pane) is in `capabilities` in `window/page.ts`. Shared code asks for the ability, not for the platform.
- `wsl.exe` translates its messages. Read its codes and columns, never its sentences.
- Time waits with `performance.now()`. The distro's clock can jump by a minute, back and forth, and never compare a Windows time with a distro's.
- Nothing updates WSL without a press on a button, because that stops every running distro, Docker Desktop's too.
- `visor durable launch` runs to its end even when setup is cancelled, because ending it early leaves the backend it started coming up. The app then stops that backend, unless `started` in the reply says it had joined one that already ran.

## Electrobun's version and the patch

The Windows app uses the same Electrobun release as the Linux one, from [`hutch.config.ts`](../../apps/app/hutch.config.ts). What was read in its 2.0.6 source, and matters here:

- It starts WebView2 with `--disable-web-security`, with no setting to turn that off. Any page could then read any other site, and an artifact could read the page around it. `package/post-build.ts` blanks the switch in `libNativeWrapper.dll`, and fails the build unless it finds it exactly once.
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

`bun run desktop:windows` builds the app, only on Windows x64. It needs both Linux terminal builds of this version in `apps/app/desktop-release`, because the app carries their SHA-256 and refuses any other build. `bun run --cwd apps/app terminal:package --release linux-arm64 linux-x64` packs them on a Mac or Linux. It writes `Visor-<version>-windows-x64.zip` and its `.sha256` beside them. Electrobun's zip is only renamed: `Visor-Setup.exe` reads a hidden folder beside it.

- **A release.** The `windows` job in [`release.yml`](../../.github/workflows/release.yml) builds it from the Linux builds of the same run. If it fails, the release gets no draft.
- **A build to try.** [`windows.yml`](../../.github/workflows/windows.yml) builds any branch when someone starts it by hand, and keeps the app and its Linux builds as downloads for a week. GitHub offers it once `main` has the file.

A build that isn't released can't download its Linux build, or finds a different one under that version. Put `Visor-Terminal-<version>-linux-x64.tar.gz` from the same run into `%LOCALAPPDATA%\dev.visor.desktop\stable\downloads` before opening the app. The app leaves a file it didn't download there, so it also does for a second distro.

The files aren't signed. Electrobun's Windows signing is experimental, and Visor has no certificate.

## Not yet seen on Windows

The published Linux build was tried by hand in WSL 2.4.11 and 3.0.5 on Windows 11. Windows reached it at `127.0.0.1`, the one-time sign-in worked, and the backend outlived the `wsl.exe` that started it. The app itself hasn't run on Windows. Try these first, in this order, and take out what's settled:

1. WebView2 starts with the patched library, and web security is on: in the app's page, `fetch('https://example.com')` must fail with a CORS error, and an artifact's script must not be able to read `parent.document`. Don't give the app to anyone before this passes.
2. The setup window shows its first screen, and the app window signs in without a reload.
3. `wsl.exe` passes a whole tarball on stdin to `tar`, and `cat` ends when the app is killed.
4. The distro stays awake for 10 minutes with the window closed, chats keep streaming, and notifications arrive.
5. No console windows flash at start, during setup or on stop.
6. The tray has the right icon, works with both mouse buttons, and comes back after Explorer restarts.
7. A second Visor brings back the first one's window.
8. A link opened with Ctrl or Shift held, or with the middle button, opens in the same window or the browser, never in a bare extra window.
9. On a clean VM: setup from no WSL to a running Visor, whether Visor opens after the restart, and what `wsl.exe` prints with virtualization off.
10. Setup updates a stopped Visor, and refuses while one runs.
11. A project and a file at its line open in VS Code.
12. A shared Visor's own certificate gives a page that can be passed.
13. The phone steps on the install page, with mirrored networking.
