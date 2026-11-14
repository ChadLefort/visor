# Visor for Chrome

Visor's Chrome extension: it adds page screenshots and element captures to a desktop conversation draft, and can let one conversation control a tab you approve.

## Run, build and test

From the repository root:

```sh
bun run extension:build      # apps/browser-extension/dist, to load unpacked
bun run extension:typecheck
bun test apps/browser-extension/
bun run test:browser browser-extension/
```

Load `dist` at `chrome://extensions` with **Load unpacked**, and choose **Reload** on its card after rebuilding.

## Where it fits

A private workspace app, `@visor/browser-extension`. It imports shared wire schemas from `@visor/shared` and small controls from `@visor/ui`, never the app or the CLI. The root `build`, `typecheck` and `check` include it.

## Docs

Using it: [connect the browser extension](https://visor.chadlefort.com/docs/connect/browser-extension/) and [capture and agent control](https://visor.chadlefort.com/docs/using/browser-extension/). Source layout, tooling and validation: [browser extension development](../../docs/internal/browser-extension.md).
