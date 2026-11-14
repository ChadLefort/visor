# @visor/editor

Visor's in-app code editor and Code view: CodeMirror 6 with Vim, language servers, comments for agents and live review of their changes.

## Run, build and test

It's TypeScript source with no build step; the app compiles it. From the repository root:

```sh
bun test packages/editor/
bun run test:browser packages/editor/
bun run typecheck
```

## Where it fits

Dependencies point one way: app, then editor, then `@visor/ui`, then `@visor/shared`. The editor never imports the app; the app hands it what it needs through `EditorHost` in `src/host.tsx`.

## Docs

Using it: [the Code view](https://visor.chadlefort.com/docs/using/code/). Layout, the host, routing and the rules for working on it: [editor internals](../../docs/internal/editor.md).
