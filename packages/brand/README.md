# @visor/brand

The mascot pixel art, brand colors, the wordmark, and the icons, banners, and logos generated from them.

## Run, build and test

```sh
bun run brand:build      # redraw every committed brand file
bun run brand:check      # part of bun run check
bun test packages/brand/
```

## Where it fits

This package imports only `@visor/shared` and has no React dependency. Apps, `@visor/ui`, and `@visor/cli-shared` import it. The React component `MascotMark` lives in `@visor/ui`.

## Docs

See [brand internals](../../docs/internal/brand.md) for file locations, updating the mark, and adding assets.
