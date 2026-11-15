# Browser extension development

How the Chrome extension is built and tested. The user guide is the [browser extension docs](https://visor.chadlefort.com/docs/using/browser-extension/).

## Build

Use the global Bun canary and the root lockfile. Do not install a separate toolchain or upgrade global Bun. From the repository root:

```sh
bun install --frozen-lockfile
bun run extension:typecheck
bun run extension:build
```

The output is `apps/browser-extension/dist`. Load it as an unpacked extension, or reload the existing extension after rebuilding. The [user guide](https://visor.chadlefort.com/docs/connect/browser-extension/) covers those steps and the matching desktop/backend requirement. Updating dependencies uses the root lockfile, not an install inside this package.

The popup reuses Visor's mark, Roboto and JetBrains Mono fonts, palette and shared controls through `base.css`, `tokens.css` and `components.css`, not the app's stylesheet. In light mode it draws the built-in GitHub Light theme. The toolbar PNGs in `assets/` come from the same Visor vector mark as the app, and the badge takes Visor's default palette.

## Source layout

`src/popup/` holds the popup UI, state and styles; `src/capture/` handles screenshots, cropping and element picking; `src/connection/` owns backend pairing, tab bindings and the tab authority that decides which tab may act and revokes it; `src/control/` executes explicitly approved agent commands. Shared Chrome fixtures live in `src/testing/`. Tests stay beside their feature. Only the popup and worker entrypoints, shared message protocol and environment types remain at the source root.

## Shared development tooling

The root build and typecheck include this package. `extension:build` delegates to `bun run --cwd apps/browser-extension build`; `extension:typecheck` delegates to its typecheck script. The build uses Bun's browser target with React Compiler enabled and fails on compiler diagnostics. It produces the manifest, popup HTML, stable worker and popup bundles, icons and its third-party notices in ignored `dist/`. Files Bun emits that no bundle refers to, like images from shared code it shook out, are left out.

From `apps/browser-extension/`:

```sh
bun run typecheck
bun run build
bun run test
bun run lint
bun run format:spacing
bun run format
bun run check
```

Lint, spacing, format and check delegate to the repository root and apply to the whole workspace. Run spacing before formatting and review the diff. The health threshold remains 95. Tests return to the root so the credential-isolating preload applies.

## Isolated validation

Tests use scripted models, local fixture backends and disposable Chrome profiles. They do not use a personal profile, live workplace accounts or paid models. See the [testing guide](testing.md) for the isolated demo and fixture conventions. A browser-rendered fixture can stand in for the desktop receiver, but that is not a native desktop installation test.

Run the worker, popup, backend and desktop-receiver checks from the repository root:

```sh
bun test --parallel=1 apps/browser-extension/ apps/app/src/server/browser-extension/ apps/app/src/server/link/browser-extension.test.ts apps/app/src/web/browser/extension/ packages/shared/src/browser-extension.test.ts
```

The popup, picker and crop checks that need a real browser are [browser tests](testing.md#browser-tests), as are the real loaded-extension tests: `src/control/loaded-control.browser.ts`, where the extension controls a fixture page for an agent, and `src/web/browser/extension/ExtensionDraft.loaded.browser.ts`, which lives with the application code its fixture also exercises. Both load the build from [`loaded-extension.fixture.ts`](../../apps/browser-extension/loaded-extension.fixture.ts) in Playwright's Chromium. Run them with `bun run test:browser browser-extension/ src/web/browser/extension/`; the extension package's test script doesn't. Each command there goes out at the extension's next five-second poll, as from Visor, so a loaded test sends a few at most. `POPUP_SCREENSHOTS=/absolute/folder` saves the popup layout test's views, and `EXTENSION_FIXTURE_EVIDENCE=1` the loaded test's desktop window, popup and captures. First-run pairing in the real popup is `src/popup/PairingForm.browser.ts`. It stubs `chrome.permissions.request` in the popup to stand in for Chrome's prompt, closing the popup or denying, since automation can't answer the real one.

The fake backends for control, the worker tests' [`worker.fixture.ts`](../../apps/browser-extension/src/control/worker.fixture.ts) and the loaded tests' [`control-backend.fixture.ts`](../../apps/browser-extension/src/control/control-backend.fixture.ts), answer with the app's own broker through [`broker.fixture.ts`](../../apps/browser-extension/src/control/broker.fixture.ts): a command's deadline starts as it's sent, it goes out once, at most one waits per grant and only its own result counts. Their `faults` stand in for a broken backend or a slow network. [`broker.test.ts`](../../apps/browser-extension/src/control/broker.test.ts) runs one contract against the broker and both fakes. Wait for a request with the fake's `arrived`, and run the worker's poll timers with fake timers and `advance`, rather than sleeping.

For manual validation:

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

Loaded-extension tests exercise the real worker and capture APIs, pressing the toolbar button as a person does, and check that the extension opens no Visor tab beside the one desktop window. The production-manifest test keeps host permission ungranted. A separate local fixture pregrants only loopback access because headless Chrome cannot approve the optional-host dialog. **That native permission prompt remains a manual check**; the fixture grant is never added to the production manifest.
