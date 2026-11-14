# @visor/shared

Types, Zod schemas and rules shared by Visor's server, client and CLIs.

## Run, build and test

It's TypeScript source with no build step. From the repository root:

```sh
bun test packages/shared/
bun run typecheck
```

## Where it fits

The bottom of the package graph: it imports no other Visor package and no React. Everything must be safe in a client bundle except files named `*.node.ts`, which may use Node and Bun; `tooling/package-boundaries.ts` checks this. Keep credentials and execution code out.

## Docs

Layout and adding an agent tool: [shared internals](../../docs/internal/shared.md).
