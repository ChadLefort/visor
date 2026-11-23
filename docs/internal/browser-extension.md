# Browser extension development

How the Chrome extension is built and tested. The user guide is the [browser extension docs](https://visor.chadlefort.com/docs/using/browser-extension/).

## Build

Use the global Bun canary and the root lockfile; don't install a separate toolchain, upgrade global Bun or install inside this package. From the repository root:

```sh
bun install --frozen-lockfile
bun run extension:typecheck
bun run extension:build
```

- The output is `apps/browser-extension/dist`. Load it unpacked, or reload the extension after rebuilding. The [user guide](https://visor.chadlefort.com/docs/connect/browser-extension/) covers that and the matching desktop and backend requirement.
- The build uses Bun's browser target with the React Compiler, and fails on compiler diagnostics. Files Bun emits that no bundle refers to are left out.
- The popup styles come from `base.css`, `tokens.css` and `components.css`, not the app's stylesheet. Toolbar PNGs in `assets/` come from the app's vector mark.

## Source layout

- `src/popup/`: popup UI, state and styles.
- `src/capture/`: screenshots, cropping and element picking.
- `src/connection/`: pairing, tab bindings and the tab authority that decides which tab may act and revokes it.
- `src/control/`: explicitly approved agent commands.
- `src/testing/`: shared Chrome fixtures.

Tests stay beside their feature. Only the popup and worker entrypoints, the message protocol and environment types sit at the source root.

## Package scripts

From `apps/browser-extension/`, `bun run typecheck`, `bun run build` and `bun run test` are the package's own. `bun run lint`, `bun run format:spacing`, `bun run format` and `bun run check` delegate to the root and cover the whole workspace. Run spacing before formatting and review the diff. Tests run from the root so the credential-isolating preload applies.

## Isolated validation

Tests use scripted models, local fixture backends and disposable Chrome profiles, never a personal profile, live workplace accounts or paid models. See the [testing guide](testing.md). A browser-rendered fixture can stand in for the desktop receiver, but that isn't a native desktop install test.

Worker, popup, backend and desktop-receiver checks, from the repository root:

```sh
bun test --parallel=1 apps/browser-extension/ apps/app/src/server/browser-extension/ apps/app/src/server/link/browser-extension.test.ts apps/app/src/web/browser/extension/ packages/shared/src/browser-extension.test.ts
```

Popup, picker and crop checks that need a real browser are [browser tests](testing.md#browser-tests):

- The loaded-extension tests, `src/control/loaded-control.browser.ts` and `src/web/browser/extension/ExtensionDraft.loaded.browser.ts`, load the build through [`loaded-extension.fixture.ts`](../../apps/browser-extension/loaded-extension.fixture.ts) in Playwright's Chromium. Run them with `bun run test:browser browser-extension/ src/web/browser/extension/`; the package's test script doesn't.
- Commands go out at the extension's five-second poll, so a loaded test sends a few at most.
- `POPUP_SCREENSHOTS=/absolute/folder` saves the popup layout test's views, and `EXTENSION_FIXTURE_EVIDENCE=1` the loaded test's window, popup and captures.
- `src/popup/PairingForm.browser.ts` covers first-run pairing. It stubs `chrome.permissions.request`, since automation can't answer Chrome's prompt.
- The fake control backends, [`worker.fixture.ts`](../../apps/browser-extension/src/control/worker.fixture.ts) and [`control-backend.fixture.ts`](../../apps/browser-extension/src/control/control-backend.fixture.ts), answer with the app's own broker through [`broker.fixture.ts`](../../apps/browser-extension/src/control/broker.fixture.ts), and [`broker.test.ts`](../../apps/browser-extension/src/control/broker.test.ts) holds all three to one contract. Their `faults` stand in for a broken backend or slow network.
- Wait for a request with the fake's `arrived`, and run poll timers with fake timers and `advance`, never sleeps.

The production-manifest test keeps host permission ungranted. A separate fixture pregrants only loopback, because headless Chrome can't approve the optional-host dialog; never add that grant to the production manifest.

## Manual validation

Chrome's native permission prompt can only be checked by hand, along with:

- Create a code in the fixture desktop settings, connect the extension and confirm the synced instance names. Do not open Visor in the extension's Chrome profile.
- On a fresh profile, paste a code and choose **Allow access to**. Approve Chrome's prompt even if it closes the popup, then reopen it: it must be paired, or **Connecting…** until it is, without retyping the code.
- Deny host access, paste an invalid or expired code and try to reuse a code. Errors must stay visible and leave capture unavailable.
- Choose a conversation and capture. Confirm that existing draft text and captures remain and no message or agent turn starts.
- Use fake form values and a local cross-origin frame. Confirm the warning appears before both controls. Page capture should retain the full viewport; element capture should include only the selected element's visible rectangle, including any sensitive pixels within it.
- Pick a partially off-screen element at high display density or fractional zoom. Check that edge pixels are retained and that the markup image and outline use the cropped coordinates.
- Pick with the mouse and keyboard, cancel with Escape, and check errors after reopening the popup.
- Fill the draft, close the desktop receiver, revoke the extension in Settings and remove a linked instance. These must not report successful delivery.
- Switch source origins during capture, disconnect or reconnect, and revoke Chrome host permission. Stale authority must not deliver a capture.
- Serve another fixture port on the same host. The capability must never be sent there merely because Chrome's permission covers it.
- Check Tab, Shift+Tab, arrow keys, Space and Enter, visible focus, pending state and announced errors. Tab must reach the conversation list before one is chosen.
- Confirm agent control starts off, the badge reads **Visor**, and turning control on shows the warning row, a **Ctrl** badge and the chip in the conversation's heading. Explicitly approve a local fixture tab, then inspect it, click a counter, fill a non-secret field and submit a fixture form. No unrelated tab or conversation should be reachable.
- Turn control off during pending work, restart the worker and navigate away from the source origin. A stale approval or late enable response must not restore access. Inspect uncertain outcomes instead of replaying mutations.
