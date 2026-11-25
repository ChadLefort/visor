# @visor/editor

Visor's in-app code editor and Code view, built on CodeMirror 6 with Vim mode, language servers, agent comments, and live diff review.

## Run, build and test

This package is TypeScript source with no build step; the app compiles it. From the repository root:

```sh
bun test packages/editor/
bun run test:browser packages/editor/
bun run typecheck
```

## Where it fits

Dependencies flow one way from app to editor, then `@visor/ui`, then `@visor/shared`. The editor never imports the app. Instead, the app supplies host capabilities through `EditorHost` in `src/host.tsx`.

## Docs

See [the Code view](https://visor.chadlefort.com/docs/using/code/) for usage and [editor internals](../../docs/internal/editor.md) for layout, host wiring, routing, and contributor rules.
