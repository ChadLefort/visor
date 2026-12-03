# @visor/shared

Types, Zod schemas, and domain rules shared across Visor's server, client, and CLIs.

## Run, build and test

This package is TypeScript source with no build step. From the repository root:

```sh
bun test packages/shared/
bun run typecheck
```

## Where it fits

This sits at the bottom of the package graph and imports no other Visor package and no React. Everything here must stay safe for client bundles except `*.node.ts` files, which may use Node and Bun APIs. `tooling/lint/package-boundaries.ts` enforces this rule. Keep credentials and execution code out.

## Docs

See [shared internals](../../docs/internal/shared.md) for package layout and adding an agent tool.
