# @visor/ui

Shared controls, overlays, keybindings, Vim navigation, themes, and styles built on React Aria Components and the tokens in [`DESIGN.md`](../../DESIGN.md).

## Run, build and test

This package is TypeScript source with no build step. From the repository root:

```sh
bun test packages/ui/
bun run test:browser packages/ui/
bun run storybook        # the controls and their states
```

## Where it fits

This sits below the editor and the app, and never imports either. The [package table](../../docs/internal/monorepo.md#packages) lists what it may import. Import each file by its own path, such as `@visor/ui/controls/controls`.

## Docs

See [UI internals](../../docs/internal/ui.md) for layout, forms, client state, persistence, and [keyboard navigation](../../docs/internal/ui.md#keyboard-navigation).
