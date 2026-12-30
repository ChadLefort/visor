# @visor/testing

Shared test utilities for Visor: the isolation guard, `renderComponent` for in-process component tests, the Playwright fixture and fixture server for browser tests, touch gestures, memory storage, `eventually`, temporary folders removed and environment variables put back after each test, Chrome launch helpers, and the demo's output contract.

## Isolation and the demo

The test preload gives every test process a temporary home, and `src/isolation/isolation.ts` gives it its own Git config and a trimmed environment, puts refusing stand-ins for real CLIs like `gh`, `jira` and `visor` first on its PATH, and refuses and reports any reach for a real CLI, the owner's home or keychain, or a connection past loopback or to the owner's Visor ports. The test preload, the Playwright config (through `tooling/test-lanes/playwright-shared.ts`) and the demo the e2e tests start (through `src/isolation/isolation-preload.ts`) all install it. Tests and fixtures that need that temporary home call `requireTestHome()`, which throws without it.

`src/demo/demo-output.ts` is the demo's output contract: `apps/app/src/dev-demo.ts` prints its banner and idle line (the bench's demo prints the banner too), and the e2e Playwright config, the iOS UI runner and the site's screenshots wait for them.

## Run, build and test

This package is TypeScript source with no build step. From the repository root:

```sh
bun test packages/testing/
bun run test:browser packages/testing/
```

Tests import files directly by path, such as `@visor/testing/browser/browser.fixture` or `@visor/testing/render.fixture`. The Playwright config runs `browser-setup.fixture.ts` as a setup project ahead of the tests that open fixture pages, and the test preload (`src/isolation/test-preload.fixture.ts`), which every workspace's `bunfig.toml` loads, resets component test state after each test.

## Where it fits

This package is for tests only. It sits above `@visor/ui` so it can reset UI keymaps and stores, and it may import lower packages. Tests for the app, browser extension, frame, site, editor, UI, `@visor/cli-shared` and `@visor/antigravity` import it, as do the demo, the bench, the e2e suites, the site screenshots and the test tooling in `tooling/ios` and `tooling/test-lanes`. Only tests, fixtures, test setup, and test tooling like the bench may import it; `tooling/lint/package-boundaries.ts` rejects any production import.

## Docs

See [testing](../../docs/internal/testing.md) for writing component and browser tests.
