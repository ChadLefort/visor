# Browser extension development

How to build and test the Chrome extension. For usage, see the [browser extension docs](https://visor.chadlefort.com/docs/using/browser-extension/).

## Build

Use the global Bun and root lockfile. Don't install a separate toolchain, upgrade global Bun, or run `bun install` inside this package. From the repo root:

```sh
bun install --frozen-lockfile
bun run extension:typecheck
bun run extension:build
```

- Output goes to `apps/browser-extension/dist`. Load it unpacked or reload after rebuilding; see the [user guide](https://visor.chadlefort.com/docs/connect/browser-extension/) for desktop and backend pairing requirements.
- The build targets Bun's browser runtime with the React Compiler and fails on compiler diagnostics.
- Popup styles come from `base.css`, `tokens.css`, and `components.css`, not the app stylesheet. `apps/browser-extension/packaging/extension.ts` renders `icon-{16,32,48,128}.png` directly into `dist/` via `mascotIconPng` from `@visor/brand/image.node`.
- `packaging/extension.ts` writes the manifest's `optional_host_permissions` from `EXTENSION_LOOPBACK_HOSTS` in `@visor/shared`, the list `ExtensionOriginSchema` accepts for HTTP, so every origin pairing allows is one Chrome can grant.

## Source layout

- `src/background/` for the service worker that answers the popup and wires the features below together
- `src/popup/` for popup UI, state, and styles
- `src/capture/` for screenshots, cropping, and element picking
- `src/connection/` for pairing, tab bindings, and tab authority grants/revocations
- `src/control/` for explicitly approved agent commands
- `src/testing/` for shared Chrome fixtures

Tests live beside their feature. Only the files on `ROOT_FILES` in `tooling/lint/feature-directories.ts` sit at the source root: the popup and worker entrypoints, the message protocols, `origins.ts`, `log.ts`, and environment types.

## Package scripts

Inside `apps/browser-extension/`, `bun run typecheck`, `bun run build`, and `bun run test` scope to this package. Run tests from the repo root so the credential-isolating preload applies.

## Isolated validation

Tests use scripted models, local fixture backends, and disposable Chrome profiles, never a personal profile, live workplace accounts, or paid models (see [testing](testing.md)). A browser-rendered fixture can replace the desktop receiver, but it doesn't test a native desktop install.

Run worker, popup, backend, and receiver unit tests from the root:

```sh
bun test --parallel=1 apps/browser-extension/ apps/app/src/server/browser-extension/ apps/app/src/server/link/browser-extension.test.ts apps/app/src/web/browser/extension/ packages/shared/src/browser/browser-extension.test.ts
```

Popup, picker, and crop checks run as [browser tests](testing.md#browser-tests):

- Loaded-extension tests (`src/control/loaded-control.browser.ts` and `src/web/browser/extension/ExtensionDraft.loaded.browser.ts`) load the build via [`loaded-extension.fixture.ts`](../../apps/browser-extension/loaded-extension.fixture.ts) in Playwright's Chromium. Run them with `bun run test:browser browser-extension/ src/web/browser/extension/`; the package's `test` script excludes them.
- Visor holds the extension's poll for up to 5 seconds and answers it as soon as a command is there. The broker fixture does the same unless `faults.answersAtOnce` makes it an older Visor.
- Set `KEEP_SCREENS=1` to attach popup layout views to the Playwright report, and `EXTENSION_FIXTURE_EVIDENCE=1` to save loaded-test windows, popups, and captures.
- `src/popup/PairingForm.browser.ts` covers first-run pairing and stubs `chrome.permissions.request` because automation can't approve Chrome's native prompt.
- [`worker.fixture.ts`](../../apps/browser-extension/src/control/worker.fixture.ts) and [`control-backend.fixture.ts`](../../apps/browser-extension/src/control/control-backend.fixture.ts) route through the app's real broker via [`broker.fixture.ts`](../../apps/browser-extension/src/control/broker.fixture.ts), with [`broker.test.ts`](../../apps/browser-extension/src/control/broker.test.ts) verifying contract parity. Use their `faults` option to simulate broken backends or slow networks.
- Wait on `arrived` for incoming requests and on `nextTurn` for work a Chrome event starts, and advance poll timers with fake timers and `advance` instead of sleeps.

The production-manifest test verifies host permission stays ungranted. A separate fixture pregrants loopback only so headless Chrome can run without the optional-host dialog; never add that grant to the production manifest.

## Manual validation

Verify Chrome's native permission prompt and these flows by hand:

- Pair from fixture desktop settings (without opening Visor in Chrome) and confirm synced instance names.
- On a fresh profile, paste a code, click **Allow access to**, approve Chrome's prompt even if the popup closes, then reopen and verify it shows paired or **Connecting...** without retyping.
- Deny host access and test invalid, expired, and reused codes; errors must persist with capture disabled.
- Capture to a conversation and confirm draft text and attachments stay intact with no turn started.
- With two desktop windows open, capture to the conversation one of them shows and confirm it lands there.
- Test fake form values and a cross-origin frame; verify the warning shows before both controls, page capture grabs the viewport, and element capture grabs only the visible box (including sensitive pixels inside).
- Pick a partially off-screen element at high DPI or fractional zoom and check edge pixels, markup, and outline coordinates.
- Pick via mouse and keyboard, cancel with Escape, and check errors after reopening the popup.
- Confirm delivery fails after closing the desktop receiver, revoking the extension, removing a linked instance, switching origins mid-capture, disconnecting, or revoking host permission.
- Serve another fixture port on the same host and confirm the capability never sends there.
- Check Tab, Shift+Tab, arrows, Space, Enter, focus rings, pending states, and error announcements (Tab must reach the conversation list first).
- Verify agent control starts off (**Visor** badge), turns on with the warning row, **Ctrl** badge, and header chip, and limits inspect, click, non-secret fill, and submit to the approved fixture tab only.
- Disable control mid-command, restart the worker, and navigate off-origin; stale approvals must not restore access, and uncertain mutations must not replay.
