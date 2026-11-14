# @visor/ui

Visor's shared controls, overlays, keys, Vim navigation, themes and styles, built on React Aria Components and the tokens in [`DESIGN.md`](../../DESIGN.md).

## Run, build and test

It's TypeScript source with no build step. From the repository root:

```sh
bun test packages/ui/
bun run test:browser packages/ui/
bun run storybook        # the controls and their states
```

## Where it fits

Below the editor and the app, above `@visor/brand` and `@visor/shared`. It never imports the editor or the app. Each file is imported by its own path, like `@visor/ui/controls`.

## Docs

Layout, forms, client state and persistence, and [keyboard navigation](../../docs/internal/ui.md#keyboard-navigation): [UI internals](../../docs/internal/ui.md).
