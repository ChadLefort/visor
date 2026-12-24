# Visor for Chrome

Chrome extension that attaches page screenshots and element captures to a desktop conversation draft, and lets an approved conversation control a browser tab.

## Run, build and test

From the repository root:

```sh
bun run extension:build      # apps/browser-extension/dist, to load unpacked
bun run extension:typecheck
bun test apps/browser-extension/
bun run test:browser browser-extension/
```

Load `dist` at `chrome://extensions` with **Load unpacked**, then click **Reload** on its card after rebuilding.

## Where it fits

This is a private workspace app, `@visor/browser-extension`. It imports shared wire schemas from `@visor/shared` and controls from `@visor/ui`, and its build draws the icons with `@visor/brand`. Production code never imports the app or the CLI; only the broker test and fixture load the app's real broker. Root `build`, `typecheck`, and `check` include it.

## Docs

See [connect the browser extension](https://visor.chadlefort.com/docs/connect/browser-extension/) and [capture and agent control](https://visor.chadlefort.com/docs/using/browser-extension/) for usage. See [browser extension development](../../docs/internal/browser-extension.md) for source layout, tooling, and validation.
