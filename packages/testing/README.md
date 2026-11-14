# @visor/testing

Visor's test harness: `renderComponent` for in-process component tests, the Playwright fixture and fixture server for browser tests, touch gestures, memory storage and the Chrome they run.

## Run, build and test

It's TypeScript source with no build step. From the repository root:

```sh
bun test packages/testing/
bun run test:browser packages/testing/
```

A test imports each file by its own path, like `@visor/testing/browser.fixture` or `@visor/testing/render.fixture`. The Playwright config runs `browser-setup.fixture.ts` once a run, and the app's test setup resets the component harness after each test.

## Where it fits

For tests only. It sits above `@visor/ui`, whose keymap and stores it resets, and may import the packages below that. The app's, the editor's, the extension's, the site's and UI's own tests import it. Only tests, fixtures, the test setup and test tooling such as the bench may import it; `tooling/package-boundaries.ts` fails anything that ships and does.

## Docs

Writing component and browser tests: [testing](../../docs/internal/testing.md).
