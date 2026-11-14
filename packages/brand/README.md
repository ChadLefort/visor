# @visor/brand

Visor's brand: Sentinel's pixels, the brand colours and wordmark, and every icon, banner and logo drawn from them.

## Run, build and test

```sh
bun run brand:build      # redraw every committed brand file
bun run brand:check      # part of bun run check
bun test packages/brand/
```

## Where it fits

It imports only `@visor/shared` and has no React. Apps, `@visor/ui` and `@visor/cli-shared` import it. The React mark, `SentinelMark`, lives in `@visor/ui`.

## Docs

Where each file is, changing the mark and adding an asset: [brand internals](../../docs/internal/brand.md).
