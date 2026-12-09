# @visor/testing

Shared test utilities for Visor, including `renderComponent` for in-process component tests, the Playwright fixture and fixture server for browser tests, touch gestures, memory storage, and Chrome launch helpers.

## Run, build and test

This package is TypeScript source with no build step. From the repository root:

```sh
bun test packages/testing/
bun run test:browser packages/testing/
```

Tests import files directly by path, such as `@visor/testing/browser/browser.fixture` or `@visor/testing/render.fixture`. The Playwright config runs `browser-setup.fixture.ts` once per run, and the test preload (`src/isolation/test-preload.fixture.ts`), which every workspace's `bunfig.toml` loads, resets component test state after each test.

## Where it fits

This package is for tests only. It sits above `@visor/ui` so it can reset UI keymaps and stores, and it may import lower packages. Tests for the app, editor, extension, site, and UI import it. Only tests, fixtures, test setup, and test tooling like the bench may import it; `tooling/lint/package-boundaries.ts` rejects any production import.

## Docs

See [testing](../../docs/internal/testing.md) for writing component and browser tests.
