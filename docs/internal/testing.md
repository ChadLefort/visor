# Testing

Every test runs on Bun, in three layers:

1. **Bun tests** (`*.test.ts`, `*.test.tsx`): unit, route, integration, and component tests on happy-dom.
2. **Browser tests** (`*.browser.ts`): one component or page on a fixture backend in real Chrome, with Playwright Test.
3. **End-to-end and visual tests** (`apps/app/e2e/*.e2e.ts`, `*.visual.ts`): the whole app on the demo.

Only Playwright drives a browser; [`browser-tests.test.ts`](../../tooling/browser-tests.test.ts) fails if a bun test reaches it.

## Running tests

| Command                         | Runs                                                                                        |
| ------------------------------- | ------------------------------------------------------------------------------------------- |
| `bun run test:affected [base]`  | Bun tests a change reaches, against `main` by default. Use this while working               |
| `bun run test:browser:affected` | The same for browser tests: a base first, then Playwright flags                             |
| `bun run test` / `test:ci`      | Every lane, four files at a time, or one for constrained machines                           |
| `bun run test:browser [file]`   | Browser tests, with `-g <name>`, `--headed` or `--debug`                                    |
| `bun run e2e`, `e2e:visual`     | End-to-end and visual tests                                                                 |
| `bun run test:timings`          | Refreshes `tooling/test-timings.json`, which orders slow files first and balances CI shares |

- Run from the repo root or an app's or package's folder. Only there does `bunfig.toml` preload `apps/app/src/test-setup.ts`, which gives each file a temporary home. Elsewhere, tests touch your real home.
- A plain `bun test` of several files needs `--isolate`. React Aria checks for a DOM once at load, so a file without one breaks later component tests, and only the first file gets the 30-second default timeout. Don't set timeouts of your own.
- Run the whole suite only before a release or when asked.
- Bun lanes and browser tests use four workers locally and one on CI. Six failed on shared fixtures, sleeps and reads taken mid-animation; four held three clean runs in a row on a 12-core Mac and more bought little. A test that fails only beside others is waiting on time or shared state. Fix that, don't lower the count.

### Affected tests

[`tooling/test-lanes.ts`](../../tooling/test-lanes.ts) runs the main lane, then component tests with `--react-compiler`, then `HEAVY_TESTS` with two workers, then Kotlin when `apps/frame/android/` changed. `test:affected` follows imports with `bun test --changed`, plus:

- `tooling/` tests always run. Changing `bun.lock`, a `bunfig.toml`, a `tsconfig`, the test preload, `test-lanes.ts` or [`import-graph.ts`](../../tooling/import-graph.ts) runs everything.
- A test that runs a file in its own process names it as one string, like `new URL('./daemon.ts', import.meta.url)` or `join(import.meta.dir, 'cli.ts')`, so a change to it finds the test.
- Tests that build a whole app go in `WHOLE_APPS`. Tests that spawn a whole server, Vite, a model runtime or a packaged app go in `HEAVY_TESTS` and use `childHome` and `runBun` from [`bun-child.fixture.ts`](../../apps/app/src/lib/bun-child.fixture.ts).
- A test that reads a file by a built path or fixture folder isn't found by a change to it. Run it by name.
- [`browser-affected.ts`](../../tooling/browser-affected.ts) also follows the fixture pages a browser test names.

## Isolation

Tests never touch the owner's config, credentials, CLIs or network: Git config, `~/.config`, `~/.pi/agent`, `~/.claude`, `~/.codex`, `~/.ssh`, the keychain, or the real `gh`, `jira`, `glab`, `op`, `docker`, `visor`, `security`, `ssh`, `claude`, `codex` and `pi`.

- Make folders with `mkdtemp` in the system temp folder, never from `homedir()` or `HOME` or in the repository, and remove them even when setup fails. Lint refuses `homedir`, `userInfo` and `HOME` reads in tests.
- Build the Git repository a test needs. Never read the checkout's history, which a shallow clone lacks. Lint refuses `git` spawns without a cwd.
- Mock services with fixture servers and CLIs with stand-in scripts passed by path, never by changing PATH. `loadConfig` (`config.fixture.ts`) gives a test its own profile.

[`isolation.ts`](../../packages/testing/src/isolation.ts) enforces this in every test process, Playwright and the demo included. It empties Git config, puts refusing stand-ins first on `PATH`, unsets `VISOR_CLI_PATH`, `VISOR_CLI_ENTRY` and `VISOR_CLI_OUT`, and fails a test that starts a real tool, `dscacheutil` or `getent`, starts the daemon without `--owner-environment-ready`, gives a child the real `HOME` or none, or reaches past loopback. `Bun.$` escapes the guard, so product code doesn't use it. A child with no guard, like a fixture with its own entry, needs an explicit `env` from the test. Code that looks up the owner's account, like `ensureBackend`, takes an `account` the test passes.

## Gates

`bun install` installs the hooks (`tooling/git-hooks.ts`). Fix what `bun run check` reports instead of suppressing it.

- `pre-commit` runs statement spacing, then Bun's formatter, on staged files, then all of `check`. `pre-merge-commit` checks the merge result. Cherry-picks, rebases and fast-forwards run no hook.
- `check` ([`tooling/check.ts`](../../tooling/check.ts)) takes about 20 seconds: types, format, generated files, lint, Fallow, the React Compiler, size budgets and the `bun run` commands docs name. It checks the working tree, not the index, and runs no tests.
- Run by hand: `bun run frame:test:kotlin` after Android changes, end-to-end and visual tests, `bun run storybook:test`, `bun run build`, the bench and `bun run health:coverage`. Nothing checks paths and links in docs. `health:coverage` writes `coverage/`, which later health runs reuse until you delete it.
- Fallow fails on any finding: `fallow:affected` on what a branch adds, `health` on complexity or a score under 92, `dead-code` on unused code or more than 55% entry points. Fix a false finding with the narrowest `.fallowrc.jsonc` setting or a reasoned `fallow-ignore-next-line`.
- `bun run lint` fails on any warning, React Doctor's rules included, and runs swift-format and SwiftLint over the iPhone app. Turn a rule off per folder in `bunfig.toml` with the reason, not per line. `max-lines-per-function` allows 80 lines; split a function when its parts do separate jobs, not to fit.
- `app:compiler` and `cli:compiler` fail on any React Compiler diagnostic, a skipped component included.
- Storybook's axe audit allows only the contrast failures in [`contrast.ts`](../../apps/app/.storybook/contrast.ts), and doesn't replace keyboard and screen reader review.

### CI and releases

- The [Checks workflow](../../.github/workflows/checks.yml) runs `check`, the bun and browser tests in two shares, and Kotlin when Android changed. Pull requests run what the change reaches. There's no paid CI, so workflows run by themselves only on a public repository.
- A `v<version>` tag runs the [Release workflow](../../.github/workflows/release.yml), which needs a matching `apps/app/package.json` version, a `CHANGELOG.md` section and the secrets its header lists. `bun run release:secrets` sets them. Run `notarytool` under `caffeinate -d` and keep the screen unlocked. The frame keystore must match the installed app's. `bun run release:cask` writes the Homebrew cask.

## What to test

Add a test only for a real regression existing tests would miss: stage flow, the workflow guard, auth and origin checks, input validation, settings persistence. Skip markup, copy, CSS and library behavior unless the text is a contract.

- Assert behavior, not its written form. Find items by label or role, not JSON fragments or class names, and run generated code instead of reading it.
- Don't copy a table from the code as the expected value, rebuild it with the code's own expression, or read back what the fixture set.
- No snapshot tests. Visual baselines are the exception, because a person reviews them.
- Don't repeat in a slower layer what a faster one asserts.

## How

- Use the cheapest layer that proves it. App behavior goes through `openFixtureApplication` with `MemoryStorage` and a scripted model. Exercise real wiring, and fake third-party tools through injectable seams.
- Never call paid models, live Jira, GitHub or workplace services. Pass fixture executable paths explicitly.
- Wait on a signal, never a sleep: `settleChat` from [`application.fixture.ts`](../../apps/app/src/server/runtime/application.fixture.ts) or `eventually` from `@visor/testing/eventually.fixture`. Before asserting something didn't happen, wait for something that should.
- Prove code wrote nothing by comparing folders with [`write-probe.fixture.ts`](../../apps/app/src/server/models/write-probe.fixture.ts), not a watcher. A test that needs a real watcher keeps writing until it hears the change.
- Never bound a test by the clock. If a limit is the behavior, let the test control what would hang.
- Delete tests a change makes obsolete. Only tests and test tooling import [`@visor/testing`](../../packages/testing/README.md).

## Component tests

Components run in process on happy-dom; [`FilterMenu.test.tsx`](../../apps/app/src/web/shared/filters/FilterMenu.test.tsx) shows the pattern.

- Start with `/** @vitest-environment happy-dom */`. Render with `renderWebComponent` ([`render.fixture.tsx`](../../apps/app/src/web/testing/render.fixture.tsx)) or, for shared controls, `renderComponent`. Answer fetches with `handleRequest`; unanswered ones fail. Pass `timeZone` for tests that read dates.
- Drive React Aria widgets with `aria.createTester` and the rest with `user`, by role and name. Wrap other state changes in `act`.
- The preload resets the DOM, query clients, persisted stores, `localStorage` and `fetch` after each test. Reset other module stores yourself, or register `restoreAfterTest`.
- Use a browser test for trusted keys (Vim, pickers), layout and geometry, phone sheets, touch, native focus and scrolling, CodeMirror, and desktop code. happy-dom also breaks on `:has()` lists, Autocomplete typing, virtual lists and date segments.

## Browser tests

[`playwright.config.ts`](../../playwright.config.ts) runs `Name.browser.ts` files. A global setup builds every fixture page once. See [`Navigation.browser.ts`](../../apps/app/src/web/vim/Navigation.browser.ts).

- Import `test` and `expect` from [`@visor/testing/browser.fixture`](../../packages/testing/src/browser.fixture.ts) or a feature fixture. Look for an existing page fixture first.
- Open pages as `openFixture(new URL('./Thing.fixture.tsx', import.meta.url))`, exactly that form, which the setup searches for. Files named `.browser.tsx` or with `.test.` in the name never run.
- Answer `/api/` with `fakeBackend` before opening the page. The rest is a 404, and nothing reaches the network.
- Use real input. Send sequences like `gg` with `typeSequence`, since the keymap drops keys more than 800 ms apart.
- Use web-first assertions and `expect.poll`; never sleep, retry or raise a timeout. Arm `scrollEnd` before scrolling, wait for `animationsDone`, `document.fonts.ready` and `sheetSettled` before reading.
- Prove a negative after a positive: `backendCaughtUp(page)` waits for requests to land, and `page.clock` runs out timers.
- Load an unpacked extension with `test.use({ extension: folder })`, in Playwright's Chromium (`bunx playwright install chromium`).
- Tools outside tests launch Chrome with `chromeExecutable()` from [`chrome.ts`](../../packages/testing/src/chrome.ts).
- Run a new test with `--repeat-each=3`.

## Database migrations

1. Change `apps/app/src/server/database/schema.ts`.
2. Run `bun run db:generate` (`--custom --name NAME` for a data step) and commit the migration, metadata and `migrations/embedded.ts` together.
3. Run `bun run db:check` and [`migrate.test.ts`](../../apps/app/src/server/database/migrate.test.ts).

Never edit a shipped migration or use `drizzle-kit push`. Inspect a profile only on a copy, with `bun run db:migrate PATH` or `bun run db:studio PATH`.

## Demo

`bun run dev:demo` starts a throwaway Visor on port 3142 with a scripted model and fixture services (`--help` lists options). It never reads your profile, and Ctrl-C deletes its data. It prints `Visor demo is idle.` once seeded work finishes. Native menus, notifications and the browser pane still need a manual check in the desktop app.

## End-to-end and visual tests

[`playwright.e2e.config.ts`](../../playwright.e2e.config.ts) builds this checkout and runs the demo on it, frozen at [`clock.ts`](../../apps/app/e2e/clock.ts)'s instant.

- Keep end-to-end tests to flows that need the full stack. All tests share one demo, so put back what you change, and a test that advances a ticket owns that ticket. Open pages with `visit` from [`demo.fixture.ts`](../../apps/app/e2e/demo.fixture.ts).
- Baselines are made only in the pinned `linux/arm64` container ([`container.ts`](../../apps/app/e2e/container.ts)). Never commit ones made elsewhere. A Playwright upgrade changes the image tag in `container.ts`, the `Dockerfile` and docs, then renews every baseline.
- To add a screen, call `capture` from [`screen.fixture.ts`](../../apps/app/e2e/visual/screen.fixture.ts), run `bun run e2e:visual:update`, look at the PNG and commit it. Mask new live areas there instead of raising tolerance.
- The [E2E workflow](../../.github/workflows/e2e.yml) runs visual tests only when started by hand.

### iPhone snapshots

- `apps/ios/VisorSnapshotTests` draws key views with Point-Free's swift-snapshot-testing, at the exact version the Xcode project and `Package.resolved` pin, and compares them with the PNGs in its `__Snapshots__` folder. It covers Home's greeting and cards, each kind of Needs you row, a transcript with a tool call, the chat composer at rest and open, the new chat composer, the terminal's composer and key bar, the runs' Live Activity on the Lock Screen and in the island, and the usage sheet.
- The data is VisorKit's captured fixtures, which `FixtureVisor` serves in place of the server, and the debug build's stand-in Live Activity runs. A view that reads the clock takes its time from the test, so Home always greets for 10 in the morning.
- `bun run ios:snapshots` compares and `--update` records. [`ios-snapshots.ts`](../../tooling/ios-snapshots.ts) makes an iPhone 17 on iOS 27.2 (24B8117) in dark mode for each run and deletes it after, since simulators and iOS builds draw text and glass differently. The tests draw in One Dark at the screen's scale with Reduce Motion on, and fail outside that script. Glass antialiases a few pixels differently each run, so a pixel may differ by a CIE delta E of 5, and one in ten thousand by more, about 300 pixels of a screen.
- The tests read references beside their source, so the snapshot target leaves PNGs out of its bundle with `EXCLUDED_SOURCE_FILE_NAMES`. Xcode ignores a folder exception there and copies them, with a libpng warning for each.
- Make and compare references on the same Mac, and look at each changed PNG before committing it. A failed run leaves the images it drew in `test-results/ios-snapshots`.
- The run builds the app from scratch, and a warning in that build fails it, since the compiler still lets a few concurrency warnings through.

## Performance

The [bench](bench.md) owns commands and metrics.

- Prove a performance change with `bun run bench --compare`. After an intended change, run the bench three times, then `bun run bench:baseline`, and commit the baseline.
- Sizes gate first loads, since timings are too noisy: a page past its budget in [`first-load-budget.ts`](../../apps/app/desktop/first-load-budget.ts), or a chunk past 500 kB, fails the build. Raise a budget only for code needed before render.
- Count work instead of timing it with [`work-count.fixture.ts`](../../apps/app/src/server/work-count.fixture.ts). A known cost is an `it.failing` test naming the finding.
- Microbenchmarks go in `<module>.bench.ts` beside the code.
