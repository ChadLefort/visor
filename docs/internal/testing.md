# Testing

Tests run on Bun across three layers:

1. **Bun tests** (`*.test.ts`, `*.test.tsx`) for unit, route, integration, and happy-dom component tests.
2. **Browser tests** (`*.browser.ts`) for isolated components or pages in real Chrome with Playwright Test and a fixture backend.
3. **E2E and visual tests** (`apps/app/e2e/*.e2e.ts`, `*.visual.ts`) for the full built app against the demo.

Only Playwright launches a browser; [`browser-tests.test.ts`](../../tooling/test-lanes/browser-tests.test.ts) fails if a Bun test tries.

## Running tests

| Command                         | Runs                                                                                              |
| ------------------------------- | ------------------------------------------------------------------------------------------------- |
| `bun run test:affected [base]`  | Bun tests reachable from changes (against `main` by default)                                      |
| `bun run test:browser:affected` | Same for browser tests (base ref first, then Playwright flags)                                    |
| `bun run test` / `test:ci`      | Full suite across all lanes (4 workers locally, 1 on CI)                                          |
| `bun run test:browser [file]`   | Browser tests (`-g <name>`, `--headed`, `--debug`)                                                |
| `bun run e2e`, `e2e:visual`     | E2E and visual regression tests                                                                   |
| `bun run test:timings`          | Refreshes `tooling/test-lanes/test-timings.json` (orders slow files first and balances CI shards) |

- Always run from the repo root, `tooling/` or a workspace package dir so `bunfig.toml` preloads the test guard, [`test-preload.fixture.ts`](../../packages/testing/src/isolation/test-preload.fixture.ts). It gives each file a temp home. The root and `apps/app` load it through `apps/app/src/test-setup.ts`, which adds the app's logging. Elsewhere, tests hit your real home. A new workspace needs a `bunfig.toml` of its own, which `test-preload.test.ts` checks.
- Plain multi-file `bun test` requires `--isolate`. React Aria checks DOM presence once at import, so a non-DOM file breaks later component tests, and only the first file receives the 30 s default timeout. Never set custom timeouts.
- Only run tests for the direct fix, by file name. Run the affected or full suites only before releases or when requested; CI runs them after a push.
- Local runs use 4 workers (6 flaked on shared fixtures/timers on a 12-core Mac; CI uses 1). If a test flakes under parallelism, fix its timing or shared state rather than lowering workers.

### Affected tests

[`tooling/test-lanes/test-lanes.ts`](../../tooling/test-lanes/test-lanes.ts) runs the lanes [`lanes.ts`](../../tooling/test-lanes/lanes.ts) builds:

- The main lane.
- Component tests with `--react-compiler`.
- `HEAVY_TESTS` (2 workers).
- Kotlin, when `apps/frame/android/` changed, or anything `apps/frame/android/tools/generate.ts` or `test-resources.ts` imports, since its Kotlin and its tests' cases are generated from that.
- Swift (`bun run test:swift`), when `apps/ios/`, `apps/macos/`, `packages/apple/`, Swift tooling (`tooling/ios/swift.ts`, `ios/swiftlint.ts`, `ios/xcode.ts`, `ios/ios-contract.ts`) or `packages/shared/shared-fixtures.json` fixtures change. Full `bun run test` and `test:ci` run it too.

`lanes.test.ts` checks the `shared-fixtures.json` list against what Swift and the Kotlin generator read. A Kotlin or Swift lane that this machine can't run (no JDK, Android SDK or Xcode) passes, and the run lists it as not run at the end. `test:affected` traces imports via `bun test --changed`, plus:

- The `tooling/` tests `REPOSITORY_TESTS` lists always run; the rest, like `notices`, run when their imports change. Edits to `bun.lock`, any `bunfig.toml` or `tsconfig`, the test preload or anything it imports, `test-lanes.ts`, `lanes.ts`, or [`import-graph.ts`](../../tooling/test-lanes/import-graph.ts) trigger all tests.
- Tests spawning another script must reference it as a literal path (`new URL('./daemon.ts', import.meta.url)` or `join(import.meta.dir, 'cli.ts')`) so affected tracking finds them.
- Test files that `check:generated` or `check:budgets` run belong to `bun run check`, and the lanes leave them out.
- Full-app build tests belong in `WHOLE_APPS`. Tests spawning servers, Vite, runtimes, or packaged apps belong in `HEAVY_TESTS` using `childHome` and `runBun` from [`bun-child.fixture.ts`](../../apps/app/src/lib/processes/bun-child.fixture.ts).
- Tests reading built artifacts or fixture directories aren't auto-detected; run them directly.
- [`browser-affected.ts`](../../tooling/test-lanes/browser-affected.ts) also traces fixture pages referenced by browser tests.

### Mac tests

Visor runs on Linux, so its tests do too. A test only a Mac can run, like one that signs with `codesign`, skips itself elsewhere with `macTest` ([`mac-app.fixture.ts`](../../apps/app/desktop/mac-app.fixture.ts)) or `test.skipIf(process.platform !== 'darwin')`. `macTests` in `lanes.ts` finds its file by that, and `bun tooling/test-lanes/test-lanes.ts --parallel=1 --mac` runs those files, as CI's `mac` job does. Never gate a test on whether a Mac's tool exists: the rule can't see it, and the test would run nowhere.

## Isolation

Tests must never touch owner config, credentials, CLIs, or network (Git config, `~/.config`, `~/.pi/agent`, `~/.claude`, `~/.codex`, `~/.ssh`, Keychain, or real `gh`, `jira`, `glab`, `op`, `docker`, `visor`, `security`, `ssh`, `claude`, `codex`, and `pi`).

- Create temp dirs with `mkdtemp` in OS tmpdir (never `homedir()`, `HOME`, or inside the repo) and clean up in `finally`. Lint bans `homedir`, `userInfo`, and `HOME` in tests.
- Initialize fresh Git repos per test instead of reading checkout history (shallow clones lack it). Lint bans `git` spawns without `cwd`.
- Use fixture servers and explicit path-injected stub CLIs, never PATH mutation. `loadConfig` (`config.fixture.ts`) creates isolated profiles.

[`isolation.ts`](../../packages/testing/src/isolation/isolation.ts) enforces this in Bun tests, Playwright, and the demo.

- **Environment by allowlist.** `forgetOwnerEnvironment` keeps only `KEPT` (locale, `TZ`, `TMPDIR`, the account, runner and terminal variables, and test switches like `KEEP_SCREENS`) and drops the owner's own directories from `PATH`. Everything else (`REX_*`, `SSH_AUTH_SOCK`, tokens, API keys, `VISOR_*`, ...) is gone before any test runs. A test that needs a variable sets it; a new runner switch goes in `KEPT`.
- **Home and config.** Temp `HOME`/XDG dirs, `homedir()` and `userInfo().homedir` answer the test home, Git config is cleared, and refusing stubs come first on `PATH`.
- **Refused.** These fail the test even when caught:
  - Real CLI spawns (including `rex`, `dns-sd`/`avahi-*`, `osascript`, `open`, `launchctl`, `defaults`), `dscacheutil`/`getent`, and daemon launches missing `--owner-environment-ready`.
  - Real or missing `HOME`, and files in the real home outside the checkout through `node:fs`, `Bun.file` or `Bun.write`. Lookups of files that aren't there pass.
  - Non-loopback network calls, and loopback ports 3141/3142.
  - Unix sockets the test didn't make (one whose directory predates the test process).
  - `Bun.secrets`.
- **Not covered.** `node:fs` in Playwright and the demo (only Bun's preload can mock it), `bun:sqlite`, `Bun.Glob` and FFI. Product code avoids `Bun.$` because it bypasses this guard; unwrapped child entries need an explicit `env`, and account-lookup code (like `spawnDaemon`) takes an injected `account`.

## Gates

`bun install` wires Git hooks via `tooling/git-hooks.ts`. Fix reported issues instead of suppressing them.

- `pre-commit` runs statement spacing, Bun and Swift formatting on staged files, and `bun run check`; `pre-merge-commit` checks merges (cherry-picks, rebases, and fast-forwards skip hooks).
- `bun run check` ([`tooling/check/check.ts`](../../tooling/check/check.ts), ~20 s) validates types, formatting, generated files, lint, Fallow, React Compiler, size budgets, and the `bun run` commands, links and repo paths docs name, against the working tree. Its generated-file, budget and docs stages run test files of their own.
- After an agent CLI updates, run `bun run agent-commands`. It compares the terminal agents' `/` menus in [`terminal-agent-commands.ts`](../../packages/shared/src/terminal/terminal-agent-commands.ts) with the agents installed on this Mac (Codex's from its published source for that version). It fails on a listed command the agent dropped, and lists the ones it added.
- Run `bun run frame:test:kotlin`, E2E/visual tests, `bun run storybook:test`, `bun run build` and bench manually.
- After a devvm update, and before a release, run `bun run devvm:check`. It tries what Visor needs of devvm [on a small VM](vms.md#tests).
- Fallow fails on `fallow:affected` branch issues, `health` complexity or score <92, and `dead-code` unused code, exports only tests, fixtures, stories or benches use, or >55% entry points. Install it with `bun add --global fallow@3.46.0`; without it both checks are skipped with a line saying so, except in CI, where they fail. Handle false positives with narrow `.fallowrc.jsonc` rules or reasoned `fallow-ignore-next-line`.
- `bun run lint` fails on warnings (including React Doctor, `swift-format`, and SwiftLint), on files outside feature directories ([`tooling/lint/feature-directories.ts`](../../tooling/lint/feature-directories.ts)), on terminal chat folders that import each other in a ring, and on hand-written `/api/` paths and bare request limits in the Android frame's Kotlin ([`kotlin-rules.ts`](../../tooling/lint/kotlin-rules.ts)). [`visor-plugin.ts`](../../tooling/lint/visor-plugin.ts) adds `visor/no-inline-query-keys` and `visor/test-sleeps`, which flags fixed waits in tests. Disable rules per directory in `bunfig.toml` with a reason, not inline, except a one-off exception to a `visor/` rule, such as a real wait in a test, which takes `// oxlint-disable-next-line <rule> -- <why>`. `visor/comments` isn't an oxlint rule: [`comment-lint.ts`](../../tooling/lint/comment-lint.ts) checks it as part of `bun run lint`, and asks each new comment for that line with a reason. It reads only the lines added since `origin/main`, committed or not, so older comments have no marker. `max-lines-per-function` is 80 lines; split by responsibility, not line count.
- `app:compiler` and `cli:compiler` fail on any React Compiler diagnostic, including skipped components.
- Storybook's axe audit allows only [`contrast.ts`](../../apps/app/src/build/contrast.ts) exceptions and doesn't replace manual keyboard/screen-reader checks.

### CI and releases

- [Checks workflow](../../.github/workflows/checks.yml) runs `check`, sharded Bun tests (2 shards), browser tests in Google Chrome (6 shards), and Kotlin when the change reaches it, all on Linux; PRs run affected tests only. Its `mac` job runs Swift's format and lint and the [Mac tests](#mac-tests), and asks for one of GitHub's few Macs only when the change reaches `apps/ios/`, `apps/macos/`, `packages/apple/`, `tooling/ios/`, a shared fixture or one of those tests. [`reach.ts`](../../tooling/test-lanes/reach.ts) decides that and Kotlin, on a push to `main` from what was pushed. When GitHub finds no Mac for a push to `main`, [Checks again](../../.github/workflows/checks-again.yml) asks for one again. On a private repository Checks and E2E run only when started by hand, and Release doesn't run.
- A release is built from its `v<version>` tag, on the owner's own machines. [`release-files.json`](../../tooling/release/release-files.json) lists its files. The tag must match `apps/app/package.json`'s version, and `CHANGELOG.md` needs a section for it.
  1. Push the tag, then build the files for the other systems from it into one folder, each with its `.sha256`:
     - The Linux terminal downloads with `bun run --cwd apps/app terminal:package --release linux-arm64 linux-x64`, on any of the machines.
     - The frame's APK with `bun run --cwd apps/frame release:apk`, signed with [the key of the installed app](../../apps/frame/android/README.md).
     - The Linux packages on x64 Linux, or WSL, with `bun run desktop:release` in the image of [`linux.Dockerfile`](../../apps/app/desktop/linux.Dockerfile).
     - The Windows app on Windows x64, [from those terminal downloads](windows.md#building-it).

     Without those machines, the [Release workflow](../../.github/workflows/release.yml) builds them all and leaves them in a draft release. Start it with `gh workflow run release.yml --ref v<version>`. Its secrets come from `bun run release:secrets` and live in the `release` environment, so the run waits until the owner approves it on GitHub.

  2. Run `bun run release:mac --built <folder>` on the owner's Mac, with the screen unlocked. It builds, signs, notarizes and checks the DMG and the Mac terminal download in a worktree of the tag, adds the folder's files, checks every file, writes `SHA256SUMS`, uploads and publishes. `--draft` stops before publishing. After a failure, run it again: finished files stay in `~/Library/Caches/dev.visor.release` until the release is public. Without `--built` it waits for the workflow's draft and takes the other files from there.
  3. Update Homebrew: with the tap (`ChadLefort/homebrew-visor`) cloned beside this repository, run `bun run release:cask`, then commit and push the tap.
  4. Update WinGet: open a pull request on `microsoft/winget-pkgs` titled `New version: ChadLefort.Visor version <version>`. It adds `manifests/c/ChadLefort/Visor/<version>`, copied from the version before with the version, the release date, the addresses and the SHA-256 of the silent installer changed. Check the folder with `winget validate` first.
- `release:mac` first says what's missing. It needs Xcode 27.3, the pinned Zig, uv, the Bun in `package.json`'s `engines`, `gh` signed in, one Developer ID Application identity (or `VISOR_SIGN_IDENTITY` naming one) and a notary profile. The profile is `visor-notary`, or the one `APPLE_NOTARY_PROFILE` names, or `APPLE_ID`, `APPLE_APP_PASSWORD` and `APPLE_TEAM_ID`. Save it once with `xcrun notarytool store-credentials visor-notary --apple-id <id> --team-id <team>`, which asks for the app-specific password itself.

## What to test

Write tests only for real regressions missed by existing coverage (stage transitions, workflow guards, auth/origin checks, schema validation, settings persistence). Skip static markup, copy, CSS, and third-party behavior unless text is a contract.

- Assert observable behavior via labels or roles, not JSON fragments or CSS classes; execute generated code rather than matching its source text.
- Never mirror production lookup tables or formulas in expectations, or assert back fixture setup values.
- No snapshot tests except human-reviewed visual baselines.
- Don't duplicate fast-layer assertions in slower layers.

## How

- Pick the cheapest layer that proves the behavior. Exercise app flows via `openFixtureApplication` with `MemoryStorage`, scripted models, and injected tool fakes.
- Never hit paid models, live Jira, GitHub, or workplace services; pass fixture CLI paths explicitly.
- Wait on signals instead of sleeps using `settleChat` ([`application.fixture.ts`](../../apps/app/src/server/runtime/application.fixture.ts)) or `eventually` (`@visor/testing/eventually.fixture`). To prove something didn't happen, wait for something that did first.
- Verify no writes by diffing dirs with [`write-probe.fixture.ts`](../../apps/app/src/server/models/write-probe.fixture.ts); tests needing real watchers keep writing until an event fires.
- Never assert wall-clock timeouts; control the blocking operation from the test instead. To keep reading a hostile text cheap, wrap it in `quickly` ([`quickly.fixture.ts`](../../packages/shared/src/time/quickly.fixture.ts)), which counts processor time, and pick a length the slow version takes about a second for.
- Delete obsolete tests. Only tests and test tooling may import [`@visor/testing`](../../packages/testing/README.md).

## Component tests

Run in-process on happy-dom (see [`FilterMenu.test.tsx`](../../apps/app/src/web/shared/filters/FilterMenu.test.tsx)):

- Add `/** @vitest-environment happy-dom */`, render via `renderWebComponent` ([`render.fixture.tsx`](../../apps/app/src/web/testing/render.fixture.tsx)) or `renderComponent`, stub all fetches with `handleRequest` (unhandled fetches fail), and pass `timeZone` for date tests.
- Drive React Aria controls with `aria.createTester`, everything else with `user` by role/name, wrapping external state changes in `act`.
- The preload resets DOM, QueryClient, persisted stores, `localStorage`, and `fetch` after each test; reset custom module stores manually or via `restoreAfterTest`.
- Move to browser tests for trusted keys (Vim, pickers), geometry, phone sheets, touch, native focus/scroll, CodeMirror, desktop code, or happy-dom bugs (`:has()`, Autocomplete typing, virtual lists, date segments).

## Browser tests

[`playwright.config.ts`](../../playwright.config.ts) runs `Name.browser.ts` after setup projects build only what the selected tests need: the fixture pages, the site or the frame (see [`Navigation.browser.ts`](../../apps/app/src/web/vim/Navigation.browser.ts)):

- Import `test` and `expect` from [`@visor/testing/browser/browser.fixture`](../../packages/testing/src/browser/browser.fixture.ts) or a feature fixture, reusing existing fixture pages where possible.
- Call `openFixture(new URL('./Thing.fixture.tsx', import.meta.url))` in that exact form so the fixture pages' setup project discovers it. `.browser.tsx` and `*.test.*` files are ignored.
- Register `/api/` routes via `fakeBackend` before opening the page (unmatched routes 404; network is blocked).
- Send real input, using `typeSequence` for multi-key chords like `gg` (the keymap drops keys >800 ms apart).
- Use web-first assertions and `expect.poll` (never sleeps, retries, or raised timeouts). Arm `scrollEnd` before scrolling, and await `animationsDone`, `document.fonts.ready`, and `sheetSettled` before measuring.
- Prove negatives after positives using `backendCaughtUp(page)` and `page.clock`.
- Load unpacked extensions via `test.use({ extension: directory })` in Playwright Chromium (`bunx playwright install chromium`). Non-test tools resolve Chrome via `chromeExecutable()` ([`chrome.ts`](../../packages/testing/src/browser/chrome.ts)).
- Verify new browser tests with `--repeat-each=3`.
- For pictures to look a layout over by eye, call `keepScreen(page, name)`; with `KEEP_SCREENS=1` it attaches them to the HTML report in `playwright-report/browser`.

## Database migrations

1. Edit `apps/app/src/server/database/schema.ts`.
2. Run `bun run db:generate` (`--custom --name NAME` for data migrations) and commit the SQL, metadata, and `migrations/embedded.ts` together.
3. Run `bun run db:check` and [`migrate.test.ts`](../../apps/app/src/server/database/migrate.test.ts).

Never edit shipped migrations or run `drizzle-kit push`. Inspect profiles only on copies via `bun run db:migrate PATH` or `bun run db:studio PATH`.

## Demo

`bun run dev:demo` launches an isolated demo on port 3142 with scripted models and fixture services (`--help` for flags), printing `Visor demo is idle.` once seeded and deleting its data on Ctrl-C. Native menus, notifications, and the browser pane still require manual desktop verification.

## E2E and visual tests

[`playwright.e2e.config.ts`](../../playwright.e2e.config.ts) builds this checkout and runs the demo frozen at [`demo-clock.ts`](../../packages/testing/src/demo/demo-clock.ts):

- Reserve E2E for full-stack flows. All tests share one demo, so restore mutations and keep ticket-advancing tests exclusive per ticket; open pages via `visit` ([`demo.fixture.ts`](../../apps/app/e2e/demo.fixture.ts)).
- Record visual baselines only inside the pinned `linux/arm64` container ([`container.ts`](../../apps/app/e2e/container.ts)). The image follows the root `package.json`'s Playwright, so upgrading Playwright means regenerating all baselines.
- Add screens with `capture` ([`screen.fixture.ts`](../../apps/app/e2e/visual/screen.fixture.ts)), run `bun run e2e:visual:update`, review PNGs, and mask live areas instead of raising tolerances.
- [E2E workflow](../../.github/workflows/e2e.yml) runs visual tests manually only.

### iPhone snapshots

- `apps/ios/VisorSnapshotTests` renders key views with pinned `swift-snapshot-testing` against PNGs in `__Snapshots__`:
  - Sign-in screen, Home greeting and cards, Needs you rows, chats select mode, Work's Assigned tickets, and a bar pinned over a list.
  - Transcript with tool call, message with a file chip, chat and new-chat composers, the new chat's Where sheet, the tool and context sheets, and the model picker.
  - Terminal composer and key bar, terminal chat approval and problem, Rex pane peek and move overlay, and linked Visors' Rex sections.
  - Linked instances' backend status, Lock Screen and island Live Activities, and the Ask Visor, Needs you and Working widgets.
  - Usage sheet, and model providers and their sign-in sheet with a code to paste or a device code.
- Uses `FixtureVisor` over `VisorKit`'s captured fixtures and debug stand-in Live Activities. Only the Home greeting has a fixed time, 10:00 AM. Other views read the real clock, so give a fixture's relative dates a set distance from now.
- Run `bun run ios:snapshots` (`--update` to record). [`ios-snapshots.ts`](../../tooling/ios/ios-snapshots.ts) boots a fresh iPhone 17 on iOS 27.2 (24B8117) in dark mode (One Dark, Reduce Motion on) and deletes it afterward; running outside this script fails. Tolerance allows CIE delta E of 5 per pixel and 1 in 10,000 pixels (~300 px) beyond that for glass antialiasing.
- Snapshot PNGs sit beside source and are excluded from the app bundle via `EXCLUDED_SOURCE_FILE_NAMES` (Xcode ignores directory exceptions and emits libpng warnings).
- Record and compare on the same Mac, inspect diffs before committing, and check failures in `test-results/ios-snapshots`. The run builds from scratch and fails on any compiler or concurrency warning.

## Performance

See [bench](bench.md) for commands and metrics.

- Prove performance changes with `bun run bench --compare`. After intentional shifts, run three times, update with `bun run bench:baseline`, and commit.
- Prove native Mac app performance changes with `bun run bench --only mac --compare` on the Mac its baseline comes from (an M1 Pro; `bun run bench:baseline --only mac` after three runs there), or on yours against your own `--baseline <file>`. `bun run bench:nightly --only mac` is its nightly lane. See [Mac](bench.md#mac).
- Bundle sizes gate first loads, failing the build past the limits in [`first-load-budget.ts`](../../apps/app/desktop/first-load-budget.ts) for a page's first load or for one file, now 577 kB (raise budgets only for pre-render necessities).
- Count operations instead of timing them via [`work-count.fixture.ts`](../../apps/app/src/server/work-count.fixture.ts), marking known costs with `it.failing`. Colocate microbenchmarks as `<module>.bench.ts`.
