# Testing

Tests come in three layers, and every one runs on Bun:

1. **Bun tests** (`*.test.ts`, `*.test.tsx`): unit, route and integration tests, and component tests on happy-dom, in `bun run test`.
2. **Browser tests** (`*.browser.ts`): one component or page on a fixture backend in a real Chrome, with Playwright Test, in `bun run test:browser`. See [Browser tests](#browser-tests).
3. **End-to-end and visual tests** (`apps/app/e2e/*.e2e.ts`, `apps/app/e2e/*.visual.ts`): the whole app on the demo, with Playwright Test, in `bun run e2e` and `bun run e2e:visual`. See [End-to-end and visual tests](#end-to-end-and-visual-tests).

Playwright is the only thing that drives a browser, in tests and in tools like the bench and the Storybook check. Bun tests never start one, and [`browser-tests.test.ts`](../../tooling/browser-tests.test.ts) fails if one reaches Playwright.

Run tests from the repo root so `bunfig.toml` loads `apps/app/src/test-setup.ts`. The preload supplies a temporary `HOME` and Pi agent directory and strips tokens; tests must never see real credentials. Bun runs it again for every file it isolates, so each file gets its own home, removed after it, and the 30-second default timeout; `--rerun-each` makes the whole home again for every run. A test takes that default rather than a timeout of its own. Without `--isolate`, Bun runs the preload once and keeps its timeout for the first file only, so a focused run of more than one file passes `--isolate`, as `bun run test` (through `--parallel`) and `bun run desktop:test` do.

### Isolation

Run tests from the repository root, or from an app's or package's own folder. Each of those has a `bunfig.toml` that loads `apps/app/src/test-setup.ts`, which gives every test file a home of its own. Bun reads `bunfig.toml` only from the folder it runs in, so a run from anywhere else gets no test home, and tests that write or delete under the home would reach the owner's real files. A test must never derive a path it writes or deletes from `homedir()` or `HOME`: make the folder with `mkdtemp`. Lint refuses `homedir`, `userInfo`, Pi's agent-folder helpers and reads of `HOME` in test files; a line that only compares or passes the value on carries a one-line exemption saying so. A test builds the Git repository it needs, the same way, and never reads the checkout's own history or state, which a shallow clone or a source archive doesn't have: lint refuses `Bun.spawn` or `Bun.spawnSync` of `git` with no options (bar `git init` and `git -C`) and a `` Bun.$`git …` `` with no `.cwd()`, since either runs in the checkout. The test config fixture (`loadConfig` in `apps/app/src/server/runtime/config.fixture.ts`) gives a test its own profile, skills and agents folders unless it names them.

Tests never touch the owner's real config, credentials, CLIs or network. That covers `~/.gitconfig` and the system Git config (whose `credential.helper` reaches the keychain), `~/.config`, `~/.pi/agent`, `~/.claude`, `~/.codex`, `~/.ssh`, the keychain, and the real `gh`, `jira`, `glab`, `op`, `docker`, `visor`, `security`, `ssh`, `claude`, `codex` and `pi`. Mock a service with a fixture server, and a CLI with a stand-in script in a temporary folder, passed by path.

[`isolation.ts`](../../packages/testing/src/isolation.ts) enforces it in every test process: the bun preload installs it, and so do both Playwright configs, through [`playwright-shared.ts`](../../tooling/playwright-shared.ts), for the runner, its workers, Chrome and the demo the end-to-end tests start (`isolation-preload.ts`). The runner removes the run's home when it exits, and takes SIGTERM and SIGHUP as Ctrl-C, so a run stopped by a timeout or a closed terminal stops its web servers and removes it too. Each test process gets a test `HOME` with `GIT_CONFIG_GLOBAL=/dev/null` and `GIT_CONFIG_NOSYSTEM=1`, and stand-ins that refuse for every tool above first on its own `PATH`. A child it starts with the inherited environment gets the same, as `process.env` is when it starts: Bun alone would give a child with no `env` the environment the process started with, real `HOME` and all, so the guard passes it explicitly. A process with no guard installed, such as a fixture started with its own entry point, has to be given an `env` by the test that starts it, for the same reason. The runner and the preload also unset `VISOR_CLI_PATH`, `VISOR_CLI_ENTRY` and `VISOR_CLI_OUT` (`forgetOwnerCli`), so no test runs or builds the owner's own visor however his shell is set up; a test that wants one passes it. A child whose environment the code under test builds from scratch still carries that Git config, since product code like process capture builds small environments on purpose and mustn't forward Git config in production for a test's sake; a value the code sets itself is checked, never replaced. It doesn't carry the home: it gets only the `HOME` it's given, which is why the guard refuses a Bun or Node child with none. On such a child's `PATH` the stand-ins go just ahead of the first folder that holds a real CLI, so a test's own stand-ins earlier on it still answer; a `PATH` with no real CLI is left as it was. The guard fails the test, naming what was touched, when it:

- starts one of the real tools above, by name or absolute path, or the OS account lookup (`dscacheutil`, `getent`), which answers the owner's real home;
- starts the backend daemon without `--owner-environment-ready`, or the backend CLI's `start`, which look the account up themselves;
- gives a child the owner's real `HOME` or a `GIT_CONFIG_GLOBAL` under it, or starts Bun or Node with no `HOME`, which then reads the real one;
- reaches anything but loopback through `fetch`, `WebSocket`, `Bun.connect` or any Node socket (`net`, `tls`, `http` and `https`); a `fetch` over a Unix socket stays on the machine whatever host its URL names.

It throws where it happens, and fails the test after it too, so code that catches the error can't hide it. `node:child_process` goes through `Bun.spawn`, so it's held the same; `spawnSync` returns the refusal as its error. `Bun.$` starts its children natively, out of the guard's sight, held only by the environment and stand-ins they inherit, so product code doesn't use it. [`isolation.test.ts`](../../packages/testing/src/isolation.test.ts) triggers every refusal. Code that resolves the owner's account, like `ensureBackend` and `createLoginAgent`, takes an `account` a test passes.

- `bun run test` runs app, desktop, package and CLI tests four files at a time, each in a fresh global, then the in-process component tests with the React Compiler, then the heavy lane below, then the frame app's Kotlin unit tests (`bun run frame:test:kotlin`), which say they're skipped on a machine without a JDK or the Android SDK.
- `bun run test:ci` runs one file at a time, heavy lane and Kotlin tests included. Use it on constrained machines too.
- `bun run test:affected` runs only the test files a change reaches, and is what to run while working on a branch. See [Affected tests](#affected-tests).
- Plain `bun test` runs files serially; pass paths for focused checks, and `--isolate` with more than one file.
- `bun run test:browser` runs the [browser tests](#browser-tests), and `bun run e2e` the [end-to-end tests](#end-to-end-and-visual-tests), each in Playwright on Bun with a config of its own. `bun run test` starts neither.
- `bun run test:timings` refreshes `tooling/test-timings.json`, which schedules slow files first, after adding or changing expensive tests. Both lanes read and update it.

Locally the bun lanes and the browser tests both run four at a time. Six once failed on timing, from fixture pages built in every worker, real-time sleeps, shared fixture servers and reads taken before a scroll, an animation or the fonts had finished. With those fixed, four held three full runs in a row of each on a 12-core Mac, with no retries: the bun lanes went from about five minutes to under two, and the browser tests from fifteen to ten. Each test takes about a third longer beside three others than beside one, so more workers buy little on that machine. CI keeps one. A test that fails only beside other workers is waiting on time or on something another test shares: fix that rather than lowering the count.

### Affected tests

`bun run test:affected` runs the same lanes as `bun run test`, each with `bun test --changed=main`: Bun follows every test file's imports and runs only the files that reach something that differs from `main`, counting uncommitted and new files. A typical branch runs about a sixth of the suite, and a change nothing imports runs none of it. Name another branch or commit to compare against after it: `bun run test:affected origin/main`, or `bun run test:affected HEAD~1` for the last commit on `main`.

Imports are all it follows, so [`tooling/test-lanes.ts`](../../tooling/test-lanes.ts) covers what they don't say:

- The tests in `tooling/` read the checkout rather than import it, like the package boundaries and the rule that no bun test reaches Playwright. All of them run every time, in a lane of their own; they take about two seconds.
- A change to `bun.lock`, a `bunfig.toml`, a `tsconfig`, the test preload (`apps/app/src/test-setup.ts` and the isolation it installs), `test-lanes.ts` itself or `import-graph.ts` runs everything, and the run says which file asked for it.
- A test that starts code in a process of its own names it by path, as `new URL('./daemon.ts', import.meta.url)`, `join(import.meta.dir, 'cli.ts')` or `import.meta.dir + '/bench.ts'`, and imports none of it. [`tooling/import-graph.ts`](../../tooling/import-graph.ts) follows those names and what the named files import, and the tests a change reaches that way run whole in a `started` lane, a few at a time like the heavy lane. Name a file one of those ways, with the path as one string, so a change to it finds the test.
- Three tests build or start a whole app from its folder: the frame page's size budget (`apps/frame/build/bundle.test.ts`), Vite's refusal to start without an owner (`apps/app/src/build/auth-startup.test.ts`) and the app's first-load budgets (`apps/app/desktop/first-load-budget.build.test.ts`, which server, desktop and end-to-end files don't run). Anything in the app, or in any package, runs them, in the same lane. A new test like them goes in `WHOLE_APPS`.
- The frame app's Kotlin unit tests run only when its Android project, `apps/frame/android/`, changed.
- A test that reads a file from disk another way, like a fixture folder, a document or a path built from parts, isn't found by a change to that file. Run that test by name with the change.

`bun run test:browser:affected` does the same for the [browser tests](#browser-tests), with [`tooling/browser-affected.ts`](../../tooling/browser-affected.ts). A browser test opens its fixture pages by URL rather than importing them, so Playwright's own `--only-changed` never sees a changed component. This follows both: what the test imports, the pages it or its helpers name, and what those pages import, stylesheets included. The site's and the frame's tests open a build of the whole app, so anything in the app or in a package runs them. A change to `bun.lock`, a `bunfig.toml`, a `tsconfig`, `playwright.config.ts`, `import-graph.ts` or the run's own setup runs every browser test. Name another base first, then any Playwright flags: `bun run test:browser:affected origin/main --headed`.

The whole suite, `bun run test` and `bun run test:browser`, runs before a release, and on every push to `main` once [CI](#ci) is on.

### CI

The [Checks workflow](../../.github/workflows/checks.yml) runs these checks split across runners, so they finish together rather than one after another:

| Job       | Runs                                                         | On                 |
| --------- | ------------------------------------------------------------ | ------------------ |
| `check`   | The build, then each part of `bun run check` as a step       | macOS              |
| `test`    | The bun lanes, in two shares (`--shard=1/2` and `2/2`)       | macOS, two runners |
| `browser` | The browser tests, in two shares                             | macOS, two runners |
| `kotlin`  | The frame's Kotlin tests, when `apps/frame/android/` changed | Linux              |

A pull request runs only what its change reaches: `test-lanes.ts --changed` and `test:browser:affected`, against the pull request's base. A push to `main`, or a run started by hand, runs everything. A share that fails doesn't stop the others, so one run reports everything that broke. `bun test --shard` balances the shares by `tooling/test-timings.json`.

The owner runs no paid CI. The workflow's jobs are skipped on a private repository unless the run is started by hand, and run by themselves on a public one, where standard runners cost nothing. The five macOS jobs are as many as a free account runs at once.

### Releases

Pushing a tag `v<version>` runs the [Release workflow](../../.github/workflows/release.yml), on a public repository only. It stops in seconds unless the tag matches `apps/app/package.json`'s version, `CHANGELOG.md` has a section for it and the frame's keystore secrets are set. Then it builds the DMG on macOS (`bun run desktop:release`), the `.deb`, `.rpm` and Arch package in `apps/app/desktop/linux.Dockerfile`'s image, and the frame's APK (`bun run --cwd apps/frame release:apk`). It checks each file against its `.sha256`, writes `SHA256SUMS`, and publishes them in a draft release that it makes public once every file is in. The Mac app is signed ad hoc unless all six Apple secrets are set, and is notarized only with them. The workflow's header lists the secrets and what each is for, and [`release-workflow.test.ts`](../../tooling/release-workflow.test.ts) fails when its files drift from the ones the docs and the site's download buttons name.

### Heavy lane

A few tests start a whole backend, Vite or the app in a Bun process of their own. Each needs seconds of CPU before it answers, and beside other workers on a busy machine that stretches past any fair timeout. [`tooling/test-lanes.ts`](../../tooling/test-lanes.ts) runs the suite in three lanes: the main lane with the component and heavy files left out (`--path-ignore-patterns`), then the component tests with `--react-compiler`, then `HEAVY_TESTS` alone with two workers, or one when the main lane has one. Every lane runs even when an earlier one fails, and the script exits non-zero if any did.

A test is heavy when it spawns a process that loads the whole server, Vite, a model runtime or a packaged app. Add its file to `HEAVY_TESTS`; `test-lanes.test.ts` fails if a listed file goes missing. A test that spawns a small fixture or a stand-in stays in the main lane. Heavy tests give each child a home from `childHome`, and run a plain Bun child with `runBun`, from [`apps/app/src/lib/bun-child.fixture.ts`](../../apps/app/src/lib/bun-child.fixture.ts), which shares one transpiler cache between children and removes the homes after each test, even one that timed out.

### Fakes and real libraries

- Unit and route tests fake third-party libraries and native tools (FFF, Chrome where it isn't what's under test, gh, jira-cli, provider SDKs) through injectable seams, and test only Visor's own logic. Code tests open FFF's index with its watcher off and a stand-in watcher from [`code-index.fixture.ts`](../../apps/app/src/server/code/search/code-index.fixture.ts), passed as `createCodeFinders({ open })` or the app's `codeFinders` option; `openFixtureApplication` does this by default.
- Real library behaviour belongs in end-to-end tests that run the real stack in their own process: the heavy lane, or the staged-backend smoke check. [`fff-watch.test.ts`](../../apps/app/src/server/code/search/fff-watch.test.ts) is the example: a real folder, FFF's own watcher and a real change heard, in the heavy lane.
- Component and interaction tests run in process, with `@testing-library/react`, `@testing-library/user-event` and `@react-aria/test-utils` on happy-dom (see [Component tests](#component-tests)). A real browser is kept for layout and geometry, CodeMirror, native focus and scrolling, and the desktop and browser-pane code, as [browser tests](#browser-tests).

## Gates

Nothing that `bun run check` rejects should reach a commit. `bun install` installs the hooks (`tooling/git-hooks.ts`), and [`checks-workflow.test.ts`](../../tooling/checks-workflow.test.ts) fails when a part of `check` has no step of its own in CI's `check` job.

| What                                | Runs                                                                                         |
| ----------------------------------- | -------------------------------------------------------------------------------------------- |
| A commit (`pre-commit`)             | Spacing and Bun's formatter on the staged files, then the whole of `bun run check`           |
| A merge commit (`pre-merge-commit`) | The whole of `bun run check` on the merged result                                            |
| A pull request, or a push to `main` | CI: `check`, the tests a change reaches, the browser tests and, when Android changed, Kotlin |

`bun run check` ([`tooling/check.ts`](../../tooling/check.ts)) runs each part in turn, and every part even after one fails. A part that passes prints one line; one that fails prints its own output and the script that runs it alone. The hooks are quiet when the check passes, bar what it skipped on this machine (the desktop typecheck without Electrobun's SDK) and a health score close to its floor, and print the check's report when it fails. `bun run check` takes about 20 seconds. Its limits:

- It checks the working tree, not the index, so a partly staged commit is checked with its unstaged changes.
- Git runs no commit hook for `git cherry-pick`, `git revert` or `git rebase`, and a fast-forward makes no commit. A merge stopped on conflicts ends with `git commit`, which runs `pre-commit`. `--no-verify` skips either hook.
- It runs no tests. A commit that changes `apps/frame/android/` gets a line saying to run `bun run frame:test:kotlin`, which needs a JDK and the Android SDK.

Every check and where it runs:

| Check                                                                                     | Commit and merge hooks, `check` | Affected tests | CI                   | Otherwise by hand, because                                              |
| ----------------------------------------------------------------------------------------- | ------------------------------- | -------------- | -------------------- | ----------------------------------------------------------------------- |
| Types: app, CLI, extension, frame, Home Assistant, site; desktop when its SDK is prepared | Yes                             |                | Yes                  |                                                                         |
| Format and statement spacing                                                              | Yes                             |                | Yes                  |                                                                         |
| Generated files: brand, notices, frame sections, design tokens, frame icons, migrations   | Yes                             | Yes            | Yes                  |                                                                         |
| Lint, with React Doctor's enforced rules                                                  | Yes                             |                | Yes                  |                                                                         |
| Fallow: health, score floor, dead code, entry-point share                                 | Yes                             |                | Yes                  |                                                                         |
| React Compiler: app and CLI                                                               | Yes                             |                | Yes                  |                                                                         |
| Budgets: the desktop app's first load, the frame page's bundle                            | Yes                             | Yes            | Yes                  |                                                                         |
| Docs name only `bun run` scripts that exist                                               | Yes                             | Yes            | Yes                  |                                                                         |
| Bun tests                                                                                 |                                 | Yes            | Yes                  | the whole suite takes minutes                                           |
| Browser tests                                                                             |                                 | Yes            | Yes                  | Chrome and minutes                                                      |
| Kotlin tests                                                                              |                                 |                | When Android changed | a JDK and the Android SDK                                               |
| End-to-end and visual tests                                                               |                                 |                |                      | a production build and minutes                                          |
| Storybook's play functions and axe audit                                                  |                                 |                |                      | a Storybook build and Chrome                                            |
| `bun run build`                                                                           |                                 |                | Yes                  | minutes                                                                 |
| Benchmarks                                                                                |                                 |                |                      | timings need a quiet machine                                            |
| Fallow with measured coverage (`health:coverage`)                                         |                                 |                |                      | runs the whole suite                                                    |
| The standalone `react-doctor` scan                                                        |                                 |                |                      | its rules are a different version from lint's, which gates              |
| Fonts and the Android launcher icons                                                      |                                 |                |                      | made with tools most machines lack, and rarely                          |
| File paths and links in the docs                                                          |                                 |                |                      | no reliable check yet: paths in prose include examples and build output |

## Component stories

- `bun run storybook` serves the real shared controls on http://localhost:6006.
- `bun run storybook:build` writes the static site to git-ignored `storybook-static/`.
- `bun run storybook:test` builds every story, then runs its play function and the a11y addon's axe audit in One Dark and GitHub Light. It drives Chrome through Playwright's library (`CHROME_BIN` or the macOS install, else Playwright's Chromium) on an ephemeral loopback port, with no app backend or live services.

Stories live beside the components as `*.stories.tsx`. The theme toolbar uses the app's built-in themes and `packages/ui/src/themes/css.ts`, including readable text colors, color scheme and shadows. The canvas loads the app's fonts, shared CSS and Tab focus tracking. No story currently needs a router or QueryClient. Avatar and TicketItem stay out because they need profile or dashboard queries and app routing.

The addon uses `a11y.test: 'error'`. The browser check fails on render errors, failed play functions, missing audits and unexpected axe violations. Four known GitHub Light palette failures remain visible in the addon and are recorded by the check, rather than changing the themes or disabling contrast globally:

| Story           | Pair                    | Measured contrast | Required |
| --------------- | ----------------------- | ----------------- | -------- |
| Badge / Accent  | accent on accent-soft   | 4.19:1            | 4.5:1    |
| Badge / Warning | warning on warning-soft | 4.11:1            | 4.5:1    |
| Badge / Danger  | danger on danger-soft   | 4.31:1            | 4.5:1    |
| Button / Danger | danger on danger-soft   | 4.31:1            | 4.5:1    |

The finite exception list is [`apps/app/.storybook/contrast.ts`](../../apps/app/.storybook/contrast.ts). It permits only one contrast violation on one node in each named story and theme; other rules and stories still fail. Automated axe checks do not replace keyboard and screen reader review.

## Health checks

`bun run health` fails any application or tooling function past the cyclomatic and cognitive limits in `.fallowrc.jsonc`, and a health score under 92; a score less than a point above that prints it and its margin. Fallow has no findings that pass with a warning: anything over a limit fails. `bun run fallow:gate` is health and dead code together, and is what `check` and CI run. Function size is a lint rule instead: `max-lines-per-function` in `bunfig.toml` allows 80 lines of code, not counting blank lines and comments. Fallow's score still drops for functions over 60 lines including blanks, so a few long components and routes are fine but a broad slide is not. Don't split a function only to shorten it. Test suites and fixtures stay in Fallow's coverage and unused-code analysis, but not its health metrics. Suite wrappers aren't runtime functions. Tests still pass the same lint, format and type checks.

`bun run lint` runs Bun's lint with the rules and per-folder overrides in `bunfig.toml`, then React Doctor's recommended rules for the app and for the CLI (`tooling/doctor-rules.ts`). Any warning fails it, so a React Doctor rule is either enforced or set `off` in `bunfig.toml` with its reason; rules that only apply without the React Compiler stay out through the compiler capability in `doctor-rules.ts`. The standalone `react-doctor` command scans with its own copy of the rules and is not a gate. When a rule doesn't fit a whole kind of code, like ordered awaits in servers and build scripts, turn it off for those folders in `bunfig.toml` with the reason, rather than suppressing it line by line; a rule set there is left out of the Doctor pass so the override holds.

The app's build fails on anything the React Compiler reports, a component it skipped included (the `onLog` in `apps/app/vite.config.ts`), and the compiler rules Bun's lint runs on the app leave some of that out, like its `Todo` bail-outs for syntax it doesn't support yet. `bun run app:compiler`, part of `check`, runs the build's own compiler (`oxc-transform-react`, through [`apps/app/src/build/react-compiler.ts`](../../apps/app/src/build/react-compiler.ts), with the options the Vite config takes from it) over every module in `apps/app/src` and the brand, editor, shared and UI packages, bar tests, fixtures, stories and benches, and prints each diagnostic as the build would, with the file, line and message. It takes well under a second. `bun run cli:compiler` does the same job for visor, which Bun's own compiler builds, by linting it with Bun's compiler rules.

`bun run dead-code`, part of `check`, runs Fallow's dead-code analysis through [`tooling/dead-code.ts`](../../tooling/dead-code.ts) and fails on any finding: unused files, exports, types, class members and dependencies, duplicate exports, import cycles and stale suppressions. A finding Fallow gets wrong takes the narrowest setting in `.fallowrc.jsonc`, or a `fallow-ignore-next-line` with the reason beside it. An entry point is never unused, so the script first fails if Fallow takes more than 55% of the files for entry points (about 44% are tests, fixtures, stories, package exports and scripts): a plugin reading too much, as Playwright's `testDir: '.'` once did, would otherwise hide every unused file without a finding.

By default, Fallow estimates coverage from imports. `bun run health:coverage` runs the suite with coverage and converts Bun's lcov into Fallow's Istanbul format through `tooling/lcov-istanbul.ts`.

The result lives in `coverage/`. Later health checks reuse it even after code changes, so regenerate it or delete it when stale. Code reached only by browser tests keeps the estimate because those tests execute in Chrome.

## What to test

Add a test only when it protects a real regression that existing tests would miss. Good targets:

- Stage flow: Manual pauses, Auto advances, blocked work resumes on a reply, Stop is per item.
- The guard: read-only stages, edits needing a worktree, forbidden merge and push commands.
- HTTP auth, origin checks and input validation.
- Settings parsing and persistence.

Don't test markup, copy, CSS or library behavior unless the text itself is a contract, like a safety warning.

Assert what the code does, not how its result happens to be written down. A test that matches a fragment of serialised JSON, a class name, an element's nesting or the path data of an icon fails when keys reorder or a component is restyled, and passes when the behavior breaks in a way the string doesn't show. Instead:

- Find the thing and compare it. [`menu.test.ts`](../../apps/app/src/desktop/menu.test.ts) finds a menu item by its label and compares the item, rather than searching the menu's JSON for a fragment.
- Read a page by its words or its roles. [`needs-you-count.test.tsx`](../../apps/app/src/web/home/needs-you-count.test.tsx) reads each count from the page's text, not from the span and class around it.
- Run generated code rather than reading it. [`desktop.test.ts`](../../apps/app/src/server/browser/desktop.test.ts) runs the script the browser pane injects in a stand-in page, at the right origin and at another, instead of checking that its source contains an `if`.

The same goes for what a test compares against:

- Don't copy a table out of the code as the expected value. It only fails when someone changes the table on purpose. Keep the rows that exercise a decision, like a name saved before a rename or an entry the table doesn't have.
- Don't build the expected value with the same expression the code uses. A truth table computed from `status === 'waiting'` checks that the expression equals itself.
- Don't read back what the test or its fixture just set up, and don't assert that something removed stays gone. Neither can fail for a reason anyone cares about.
- Don't repeat in a slower layer what a faster one already asserts. A browser test keeps what needs a browser: what fits, what's on screen, what a tap does.

Don't write snapshot tests (`toMatchSnapshot`, `toMatchInlineSnapshot`). A snapshot only says the output changed, so every legitimate change regenerates it and it catches nothing. Assert the invariant that matters instead, like "every `/api` route rejects a request without a session". Visual baselines in `apps/app/e2e/visual` are the one exception: they compare pixels a person reviews.

## How

- Use the cheapest layer that proves it. Pure functions get pure tests. Application behavior goes through `openFixtureApplication` with `MemoryStorage` and a scripted faux model (`application.workflow.test.ts` shows the pattern).
- Exercise the real wiring rather than recreating the behavior in a fixture.
- Write a test that needs a real browser as a [browser test](#browser-tests). Chrome comes from `CHROME_BIN` or the macOS install, else Playwright's own Chromium (`bunx playwright install chromium`).
- Use temporary directories, scripted providers and local fixture servers. Never call paid models, live Jira, GitHub or workplace services. Pass fixture executable paths explicitly rather than changing PATH and risking discovery of a real command.
- Remove tests that a change makes obsolete instead of keeping them alive.
- Wait on a signal, never a sleep. `settleChat(app, key)` from [`application.fixture.ts`](../../apps/app/src/server/runtime/application.fixture.ts) resolves once a chat or ticket has nothing running, as Pi Durable reports it. For anything else, `eventually(check, { message })` from `@visor/testing/eventually.fixture` asks until `check` gives something truthy, by a deadline; bun tests in the app, the packages and the CLI all use it.
- Before asserting that something didn't happen, make something happen that should and wait for that: a positive sentinel. [`ReminderNotifications.browser.ts`](../../apps/app/src/web/notifications/ReminderNotifications.browser.ts) waits for the to-do's notice before checking the meeting's never showed, so a page that hadn't planned anything yet can't pass.
- To check that code wrote nothing, compare the folder before and after rather than listening for changes. A file watcher reports a test's own setup late and in no order, and can't tell it from the code's writes. [`write-probe.fixture.ts`](../../apps/app/src/server/models/write-probe.fixture.ts) notes every file and says which are new, gone or different, by name, and [`write-probe.test.ts`](../../apps/app/src/server/models/write-probe.test.ts) proves it can say so.
- A test that needs a real file watcher to hear something keeps making the change until it's heard, since a watcher that isn't listening yet misses a single write. [`fff-watch.test.ts`](../../apps/app/src/server/code/search/fff-watch.test.ts) does.
- Never bound a test by the clock, like "finished in under four seconds". It fails on a busy machine and proves nothing on an idle one. If a time limit is the behavior, make the thing that would hang the test's own to control, as [`capabilities.test.ts`](../../apps/app/src/server/cli/capabilities.test.ts) does with a marker file.
- Remove every folder a test makes, including when its setup fails partway, and make them under the system's temporary folder, never inside the repository.
- The shared harness, for component and browser tests alike, is [`@visor/testing`](../../packages/testing/README.md). Only tests, fixtures, the test setup and test tooling may import it; `tooling/package-boundaries.ts` fails anything that ships and does.

## Component tests

New component and interaction tests run in process, on happy-dom with Testing Library, not in Chrome. They need no Chrome or fixture build, so they run in a fraction of the time. [`FilterMenu.test.tsx`](../../apps/app/src/web/shared/filters/FilterMenu.test.tsx) (a React Aria menu), [`ProfileFields.test.tsx`](../../apps/app/src/web/profile/ProfileFields.test.tsx) (a form saving through a fixture backend) and [`CronSidebarList.test.tsx`](../../apps/app/src/web/crons/CronSidebarList.test.tsx) (an app sidebar with a router) show the pattern.

- Start the file with `/** @jest-environment happy-dom */`. Bun gives only that file a DOM, and takes it away after, so server tests never see a `window`, even in the same worker.
- An app component renders with `renderWebComponent` from [`apps/app/src/web/testing/render.fixture.tsx`](../../apps/app/src/web/testing/render.fixture.tsx), and awaits it. It renders the component as the root route of a fresh memory-history router, loaded before it renders and returned as `router`, inside `PreferencesProvider`, with the dashboard query holding the shared `dashboard` fixture. Pass `route` for where it starts (`/` by default, with any search), `validateSearch` for the search the root checks, `routes` for the routes a component links to or matches (the component shows them through an `<Outlet />`), and `dashboard` for other data, or `null` for none. Build the router this way rather than at module level, so no test inherits another's history.
- A shared control renders with `renderComponent` from [`packages/testing/src/render.fixture.tsx`](../../packages/testing/src/render.fixture.tsx), which the app's helper wraps. It provides English React Aria, a fresh query client (`testQueryClient()`, or pass `queryClient` with the cache the component starts from) and any `wrapper` you pass. Both take `handleRequest`, which answers fetches as a browser test's `fakeBackend` does; any fetch it leaves unanswered fails. happy-dom's own loads skip that stub, so the render also stops it opening pages, like a link's new window, and answers anything else it loads itself with a 404, and throws if happy-dom doesn't expose the settings that does it. Nothing reaches the network.
- Both take `timeZone`, the IANA zone the test's dates read in (like `'UTC'`), for `Date` and for `@internationalized/date`, which otherwise keeps the first zone it reads, and `renderWebComponent` takes `desktop`, a desktop bridge such as `fakeDesktopBridge()` returns, set as `window.visorDesktop` before the router loads. Each holds until the test ends and is put back after it, so a file needs no `beforeAll` or `afterEach` of its own for them. Anything else a helper changes outside the DOM it can hand to `restoreAfterTest` from the UI fixture, which the reset runs after the test.
- Both return Testing Library's queries with `user`, a `user-event` instance, and `aria`, React Aria's [test utils](https://react-aria.adobe.com/testing) user. Drive React Aria widgets through their testers, like `aria.createTester('Menu', { root: trigger })`, and everything else with `user`. Query by role and name. A tester holds on to its trigger, so make a new one when the trigger can be replaced.
- `waitFor` and `findBy` wait up to 5 seconds (`asyncUtilTimeout`, set by the render fixture), not Testing Library's 1. Where a test waits on a fixture answer, hold it on a promise the test resolves rather than waiting longer.
- Wrap anything that changes state outside `user` or a tester, like calling `.focus()` yourself or setting a store, in `act`.
- After each test in a file with a DOM, the preload (`apps/app/src/test-setup.ts`) delivers TanStack Query's pending notifications while the DOM is still there, unmounts what it rendered, clears the app's toasts, removes React Aria's live region, clears its query clients, resets every persisted store to its defaults (`resetPersistedStores`) and clears the keymap, clears `localStorage`, puts `fetch` back, and runs the `restoreAfterTest` callbacks, newest first. The stores reset before `fetch` goes back, so a store that saves when it changes reaches no server. `fetch` and the callbacks are put back even when an earlier step throws, so a stub or a zone never reaches a later file. It runs from the preload so it holds when one process runs several files, as a plain `bun test` does; [`component-reset.test.ts`](../../apps/app/src/web/testing/component-reset.test.ts) checks that. `renderWebComponent` also forgets the remembered search text and starts `useNow`'s clocks again (`forgetClocks`), as a page load does. Other plain module stores, like the side chats' or the conversation list's, keep their state, so a test that changes one resets it itself.
- A browser test's fixture page can export its component, data and routes for the in-process test, building its own router only when it finds `#root`, as [`CronSidebarList.fixture.tsx`](../../apps/app/src/web/crons/CronSidebarList.fixture.tsx) does. CSS imports load but don't apply.
- happy-dom falls short of a real browser in ways these tests found:
  - Vim and the pickers' keys need trusted key events, which happy-dom can't send, so those stay browser tests.
  - `:has()` with a list of relative selectors, like the Vim pane engine's `section:has(> h2, > header h2)`, throws, so even which panes the engine finds can't be checked in process.
  - Typing into a React Aria Autocomplete's search with `user.type` crashes React; set the value and send one `input` event instead.
  - There's no `EventSource` or WebCodecs.
  - Virtualized lists render nothing until their sizes are faked.
  - Selectors for keys containing quotes fail.
  - A popover's autofocus lands on its dialog, not the field inside.
  - The date fields' segment stack overflows.
  - `getModifierState('AltGraph')` returns `altKey`.
- `bun run test` runs these files in a lane of their own with `--react-compiler`, so components run compiled, as the app ships them. `tooling/test-lanes.ts` finds them by the happy-dom comment. The flag compiles every component and hook a process loads, and Bun has no way to set it per file, so the main lane, whose tests run uncompiled, leaves these files out. A plain `bun test` of a file runs it uncompiled; add `--react-compiler` to match the suite.

Keep a test in a real browser, as a [browser test](#browser-tests), when a real browser is what it proves. A click that has to land where the control shows needs one: Playwright's `locator.click()` fails when the element is missing, covered or off screen, which neither a script's `.click()` nor `user.click` notices. happy-dom has no layout, so sizes, positions, scrolling, `IntersectionObserver` and media queries are all stand-ins. That covers:

- Layout and geometry, like `UnitNumberField`'s stepper position, and computed styles, like `ConfirmDialog`'s button tones.
- Phone widths and bottom sheets, touch, and native focus and scrolling.
- CodeMirror and the editor, the browser pane and desktop code.

A test that proves both stays split: [`FilterMenu.browser.ts`](../../apps/app/src/web/shared/filters/FilterMenu.browser.ts) keeps the phone sheets beside the in-process desktop menus, and [`CronSidebarList.browser.ts`](../../apps/app/src/web/crons/CronSidebarList.browser.ts) keeps only whether the rows fit.

## Browser tests

A browser test runs one component or page on a fixture backend in a real Chrome, with Playwright Test on Bun (`bun --bun playwright test`, which the scripts run). [`playwright.config.ts`](../../playwright.config.ts) runs them, and only them: files named `Name.browser.ts` beside their source, anywhere but `node_modules`. Bun's runner only takes `.test.` and `.spec.` files, so it never picks one up. [`browser-tests.test.ts`](../../tooling/browser-tests.test.ts) fails if a bun test reaches Playwright through any chain of the checkout's imports, if a browser test's name has `.test.` in it, or if one is named `.browser.tsx`, which the config would never run. [`browser.browser.ts`](../../packages/testing/src/browser.browser.ts) tests the harness itself.

Tests spread over workers, a file's tests too (`fullyParallel`): four locally and one on CI, where the Checks workflow runs them in two shares beside the bun lanes. In the browser and e2e tests an action, like a click or a `waitForEvent`, gives up after 10 seconds (`actionTimeout`), so a stuck one fails as that rather than as the test's timeout; navigation keeps the test's. Before any test runs, the global setup ([`browser-setup.fixture.ts`](../../packages/testing/src/browser-setup.fixture.ts)) builds every fixture page in one `Bun.build`, about 2 s, into a folder it deletes after, and the site's ([`apps/site/src/browser-setup.ts`](../../apps/site/src/browser-setup.ts)) builds the site with Astro, about 3 s. Tests only serve what they built, so workers never build or wait on each other.

| Command                         | Runs                                                                    |
| ------------------------------- | ----------------------------------------------------------------------- |
| `bun run test:browser`          | Every browser test, four workers (one on CI).                           |
| `bun run test:browser <file>`   | One file; add `-g <name>` for one test, or `--headed` and `--debug`.    |
| `bun run test:browser:affected` | Only the files a change reaches; see [Affected tests](#affected-tests). |

The examples: [`Navigation.browser.ts`](../../apps/app/src/web/vim/Navigation.browser.ts) (trusted keys, scrolling and resizes), [`FilterMenu.browser.ts`](../../apps/app/src/web/shared/filters/FilterMenu.browser.ts) (phone bottom sheets), [`RunDetails.browser.ts`](../../apps/app/src/web/runs/RunDetails.browser.ts) (widths, a phone context and request bodies) and [`FileEditorFiles.browser.ts`](../../packages/editor/src/file-editor/FileEditorFiles.browser.ts) (CodeMirror, Vim ex commands and saves).

- **Import `test` and `expect`** from [`@visor/testing/browser.fixture`](../../packages/testing/src/browser.fixture.ts), or from a feature's own fixture built on it, like the editor's [`file-editor-page.fixture.ts`](../../packages/editor/src/file-editor/file-editor-page.fixture.ts) with its `openEditor`. A test never assumes another ran before it in the same worker.
- **Open the page** with the `openFixture` fixture: `await openFixture(new URL('./Thing.fixture.tsx', import.meta.url), { search })`. The setup finds the pages to build by that `new URL(…, import.meta.url)` form in `*.browser.ts` files and `*.fixture.ts` helpers, so name a page that way; opening one it didn't build fails, saying so. It's served from the test's own loopback `Bun.serve`, at `/fixture/<its path>`, or at `path` for one that routes from its address, like `path: '/'`. Any other page on that server is the same page, so a reload after `pushState` still loads it. A page that fails to build fails the setup, with Bun's messages. It waits for the load event; then wait for something the page shows. The page loads the stylesheets its imports build, unless you pass `styles: false` for one laid out by its own inline styles. Vite's `?inline` CSS and Pierre's diff `?worker` are built for every page, and its other `?inline`, `?worker` and `?url` imports become empty strings. A page that needs stand-ins of its own, like a fake terminal, exports its Bun plugins as the default of `Thing.plugins.fixture.ts` beside it, as [`CodeSplit.plugins.fixture.ts`](../../apps/app/src/web/code/CodeSplit.plugins.fixture.ts) does. `page.reload()` and `page.goto()` wait for the new page's own load event.
- **The fake backend** is `page.route`. Every `/api/` request gets a 404 until the test answers it. `fakeBackend(page, handleRequest)` answers in the test's process with a web `Request` and `Response`, and passes on what it leaves unanswered. A third argument answers other paths than `/api/`, like `fakeBackend(page, handle, '**/fixture-appearance')`. A request for a stream, like an `EventSource`, goes on to the test's server, which answers it with the same handlers as it streams, and stops with the test, so a stream one test leaves open never reaches the next: return a `Response` over a `ReadableStream` and write to it as the test goes. Register it before opening the page, keep what the page sent (like `saves`) in the handler's closure, and assert on it in the test. It runs on Bun, so it can read and write real files. It throws for a page that isn't the test's own. To hold an answer until the test has checked something, await a promise the test resolves, as the editor fixture's `releaseEditorConfig` does, rather than sleeping.
- **Nothing reaches the network.** The config starts Chrome with every host but `127.0.0.1` unresolvable, and each test gets a fresh browser context, so no storage, cookies or service workers carry over.
- **Input is real.** Use `page.keyboard` (`press('Control+l')`, `type(':w copy.ts')`, `press('ControlOrMeta+e')`), `locator.click()` and `page.mouse`. They send the trusted events Vim and the pickers need, and a click fails when something covers the element. Only `press('Shift+G')` presses Shift first; `type('G')` and `press('G')` send `G` with `shiftKey` false. Each key is handled before the next is sent.
- **Key sequences** the app reads as one, like the leader's ` e` or Vim's `gg`, go through `typeSequence(page, ' e')`. The keymap drops a sequence whose keys arrive more than 800 ms apart, which a busy machine can stretch `page.keyboard` to; `typeSequence` stamps each key 10 ms after the last. A string holds letters, digits, Space and brackets, with Shift held for a capital. A list also holds chords: `['q', 'Ctrl+k']`, and `['Alt+j']` for a Mac's Option and J, which sends the character a Mac types there (∆) on J's key, as Vim and the keymap read it; Playwright's own `Alt+j` sends a plain `j` with Alt held. `stampedKeys(page)` keeps stamping across several `type` calls, for a test that does something between a sequence's keys.
- **Viewport and media**: `test.use({ viewport, reducedMotion, isMobile, hasTouch })` for a file or `test.describe`, and `page.setViewportSize` mid-test. The default is 1280 × 900 with no reduced motion. Single taps are `locator.tap()` with `hasTouch`; a swipe or a pinch is `moveTouches(page, [{ from, to }])` from [`browser-touch.fixture.ts`](../../packages/testing/src/browser-touch.fixture.ts). Fixture pages carry `<meta name="viewport" content="width=device-width">`, so a phone width lays out at that width, with or without `isMobile`.
- **An unpacked extension** loads with `test.use({ extension: folder })`: the test's `context` is then a persistent one in Playwright's own Chromium (`bunx playwright install chromium`), since branded Chrome ignores `--load-extension`. It gets 5 seconds to close after the test, then its browser, which Chromium names over CDP, is killed and the run says so ([`persistent-browser.fixture.ts`](../../packages/testing/src/persistent-browser.fixture.ts)), since Playwright alone waits 30, the whole teardown's budget. Its service worker is `context.serviceWorkers()[0] ?? await context.waitForEvent('serviceworker')`. A `deviceScaleFactor` there is Chromium's own scale too, which `captureVisibleTab` draws at. [`apps/browser-extension/loaded-extension.fixture.ts`](../../apps/browser-extension/loaded-extension.fixture.ts) builds the extension as it ships, with loopback pregranted for a fixture backend, and `pressAction` presses the toolbar button with CDP's `Extensions.triggerAction` and returns the popup that opens. [`loaded-control.browser.ts`](../../apps/browser-extension/src/control/loaded-control.browser.ts) and [`ExtensionDraft.loaded.browser.ts`](../../apps/app/src/web/browser/extension/ExtensionDraft.loaded.browser.ts) use it.
- **Assert with web-first assertions**: `expect(locator).toBeFocused()`, `toHaveText`, `toHaveAttribute`, `toBeInViewport`, and `expect.poll(() => …)` for a value the page or the fake backend holds. Never sleep, retry or raise a timeout. A page hook the fixture sets on `window` is read with `page.evaluate('window.thing()')`. Validate JSON the page stored with a Zod schema.
- **Prove a negative after a positive.** Wait for what the page shows once the action is handled, then check what didn't happen. `backendCaughtUp(page)` resolves once every request the page had started has reached the fake backend. `page.clock.install()` before opening the page and `page.clock.runFor(ms)` run out a timer without waiting for it.
- **Read after motion stops.** A wheel, a key or a smooth `scrollTo` goes on scrolling after it's sent: arm `scrollEnd(locator)` before the input, then await what it returns before reading a position. Read geometry after an animation with `animationsDone(locator)` once something says it has started, and wait for `document.fonts.ready` before measuring text. When `expect.poll` waits for a reading, assert on the reading that satisfied it rather than taking a new one.
- **Phone sheets** slide in, and a click while one is moving lands elsewhere, or scrolls the page and closes it, and a key sent before focus moves in goes to the page behind. `sheetSettled(page)` waits for a sheet to open, finish entering and hold focus; call it only where a sheet opens. A desktop popover is ready once focus is inside it: `expect(page.locator('[role=menu]:focus-within')).toBeAttached()`.
- Selectors are strict: a locator that matches two elements fails, where `querySelector` took the first.

### Writing one

1. Make the page: `Thing.fixture.tsx` beside the component, rendering it with the data it needs and setting any hooks the test reads on `window`.
2. Write `Thing.browser.ts` beside it. Import `test` and `expect` from the harness or a feature's fixture, and type a helper that takes `openFixture` as `OpenFixture` from the harness.
3. In each test, answer the backend with `fakeBackend`, open the page with `openFixture`, wait for what it shows, then drive it with real input and assert with web-first assertions.
4. Run it with `bun run test:browser <file>`, then a few times over with `--repeat-each=3` to show it holds up beside other workers.

Look for a helper before writing one: a feature fixture may already open the page you need ([`sidebar-routes-page.fixture.ts`](../../apps/app/src/web/shell/sidebar-routes-page.fixture.ts), the editor's [`file-editor-page.fixture.ts`](../../packages/editor/src/file-editor/file-editor-page.fixture.ts) and [`file-review-page.fixture.ts`](../../packages/editor/src/file-editor/file-review-page.fixture.ts)), and keys, touch and DevTools sessions have shared helpers above.

A tool that drives a browser outside a test, like the bench or the Storybook check, uses Playwright's library, `chromium.launch` from `playwright`, with `executablePath: chromeExecutable()` from [`chrome.ts`](../../packages/testing/src/chrome.ts). Its own browser tests are browser tests like any other, like the bench's [`browser.browser.ts`](../../apps/app/src/build/bench/browser.browser.ts), which passes Playwright's `browser` fixture in.

## Database migrations

For an app-table change:

1. Update the schema in `apps/app/src/server/database/schema.ts` or `apps/app/src/server/auth/local-schema.ts`.
2. Run `bun run db:generate`, or `bun run db:generate --custom --name NAME` for a custom data step. Keep the generated migration, metadata and `migrations/embedded.ts` together so packaged builds carry the migration.
3. Run `bun run db:check` and the migration tests. Never edit a shipped migration or use `drizzle-kit push`, which bypasses migration history.

[`migrate.test.ts`](../../apps/app/src/server/database/migrate.test.ts) checks schema/migration agreement, upgrades from older Drizzle migrations, refusing a profile from a newer build, rollback of a migration that breaks a reference, and Bun/Vite bundles migrating without adjacent files.

Use the connection from `owned-store.ts`, not a second SQLite connection to the app's file. To inspect a profile safely, copy it to a temporary directory and run `bun run db:migrate PATH` or `bun run db:studio PATH` on the copy. Both hold its lock and refuse a profile owned by a running backend. Studio can change or delete data.

## Demo

`bun run dev:demo` starts a temporary Visor on port 3142. It has a scripted model, five tickets, a project and chats in a temporary Git repository, a fixture site, a fixture Home Assistant with the office's work calendars, a stand-in iPhone simulator showing the chamber board, and a separate Chrome for browser tools. That Chrome comes from `CHROME_BIN` or the macOS install, with its own profile and a mock keychain, so it never asks for Keychain access. `bun run --cwd apps/app demo:assets`, with ffmpeg installed, renders the iPhone's screen and the design mockup in `apps/app/src/demo/assets` from the demo repository.

| Option        | Effect                                                                                        |
| ------------- | --------------------------------------------------------------------------------------------- |
| `--no-open`   | Don't open an app tab; run the browser-tool Chrome headless.                                  |
| `--fresh`     | Show first-run setup with no seeded data. Model sign-ins and tool checks stay local fixtures. |
| `--port 3150` | Use another port to run beside an existing demo, or `0` for one the system picks.             |
| `--desktop`   | Wait for the desktop app instead of starting the demo Chrome.                                 |
| `--no-chrome` | Start no Chrome for the browser tools.                                                        |
| `--now TIME`  | Seed the calendar, to-dos and reminders around this ISO time instead of now.                  |
| `--linked`    | Link a stand-in second Visor, GLaDOS, that hand-offs report back from.                        |
| `--no-jira`   | Leave Jira intake off. Otherwise the seeded demo polls the fixture Jira every 15 seconds.     |
| `--help`      | Print these options and exit. An unknown option fails with them instead of starting a demo.   |

The demo never reads your profile or credentials or calls real models, Jira or GitHub. Ctrl-C deletes its data. It prints `Visor demo: <origin>` once it serves, and `Visor demo is idle.` once every seeded ticket and chat has finished its scripted work: nothing running on the board, and no conversation with a turn going, a message waiting or a subagent working. It looks again after every commit, so the line comes as soon as that's true.

Use it for web UI work. The desktop app attaches to your real profile, so native menus, notifications and the inline browser pane still need a separate manual check.

## End-to-end and visual tests

[Playwright Test](https://playwright.dev/docs/intro) drives a real Visor in a real browser, apart from `bun run test` and `bun run check`, with its runner on Bun (`bun --bun playwright test`). The tests live in [`apps/app/e2e/`](../../apps/app/e2e), named `*.e2e.ts` and `*.visual.ts` so Bun's runner never picks them up, and [`playwright.e2e.config.ts`](../../playwright.e2e.config.ts) sets them up. The browser tests' config never starts the demo, and each config writes its own report, to `playwright-report/browser/` or `playwright-report/e2e/`, and results, to `test-results/browser/` or `test-results/e2e/`.

| Command                     | Does                                                                                                                                                          |
| --------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `bun run e2e`               | Runs the functional flows on this machine, in Chrome from `CHROME_BIN` or the macOS install, else Playwright's Chromium (`bunx playwright install chromium`). |
| `bun run e2e:visual`        | Compares screenshots with the committed baselines in the pinned Linux container.                                                                              |
| `bun run e2e:visual:update` | Accepts the current screenshots as the baselines, in the same container.                                                                                      |

Each run builds this checkout for production into git-ignored `apps/app/e2e/.build/`, then Playwright's `webServer` starts the [demo](#demo) with `--port 0`, serving that build as the bench does. The demo holds the port the system gave it until its server binds it, and Playwright reads the origin from the line it prints, for the tests (`VISOR_E2E_ORIGIN`); the visual run's Storybook server says where it serves the same way. The demo has its own temporary HOME, profile and Git repository, strips tokens from its environment, and uses its scripted model and fixture Jira, GitHub and Google, so a run never touches your profile, home or keychain. The demo's own browser-tool Chrome stays off (`--no-chrome`), as no test drives it. It seeds its calendar, to-dos and reminders around one fixed instant (`--now`, from [`apps/app/e2e/clock.ts`](../../apps/app/e2e/clock.ts)), and every page's clock is frozen at the same instant. The instant is years ahead, since the server runs on the real clock and refuses seeds already in the past, like a snooze that has ended. Playwright starts no test until the demo prints that it's idle, so its scripted tickets and minute-long chat never move under a page. Playwright stops it with SIGINT afterwards, and the demo deletes its data. On failure, `playwright-report/e2e/` holds the HTML report and `test-results/e2e/` the traces; `npx playwright show-trace <trace.zip>` opens one.

### Which layer

Three layers test the web app, from cheapest to dearest:

1. **In-process component tests** ([Component tests](#component-tests)): Testing Library on happy-dom, with fakes for the backend and libraries. The default for components, forms, menus, dialogs and lists.
2. **Browser tests** ([Browser tests](#browser-tests)): one component or page on a fixture backend in a real Chrome, for what needs a real browser but not the whole app: layout and geometry, phone widths, native focus and scrolling, CodeMirror.
3. **Playwright end-to-end tests**: the whole app on the demo's full stack, for flows that need the server, its streams, real libraries and the page together:
   - a ticket moving to its next stage;
   - the Code view hearing a change written to disk, through FFF's real watcher;
   - the backend refusing other hosts and cross-origin writes;
   - Settings saving and reloading;
   - the phone layout of a real page.

Keep each flow short. Every test in a run shares one demo, so a test that changes a setting puts it back, and a test that advances a ticket owns that ticket alone. Use Playwright's locators by role and name and its web-first assertions (`expect(locator).toBeVisible()`, `expect.poll`); never sleep and never retry a click. The root marks `<html data-hydrated>` once React has hydrated. Open a page with `visit(page, path)` and reload with `reload(page)` from [`apps/app/e2e/demo.fixture.ts`](../../apps/app/e2e/demo.fixture.ts), which wait for it, so a click lands on a live control. The demo trusts every loopback request as the owner's, so sign-in itself isn't tested here.

### Visual baselines

`apps/app/e2e/visual/stories.visual.ts` captures every story of the built Storybook in One Dark and GitHub Light. The rest capture the built app on demo data, one file per area, each test named for the view it shows:

| File                      | Covers                                                                                                                                                                                                                 |
| ------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `shell.visual.ts`         | Home with Needs you, the sidebar collapsed, the command palette, a toast, an empty and an error state, and the Mac app's window (Home, a chat and the instance switcher) through a stand-in for its bridge             |
| `conversations.visual.ts` | A chat with tool calls, a code block and a table; tickets waiting on approval, with their checklist and run details, and blocked on a question; the model picker; the `@` and `/` menus; a chat's changes; an artifact |
| `work.visual.ts`          | The Board, Jira and an issue, GitHub, a pull request's conversation, changed files and checks, Projects and the Archive                                                                                                |
| `planning.visual.ts`      | To-dos, the Calendar's month, week and agenda, and the event and to-do editors                                                                                                                                         |
| `bot.visual.ts`           | The Crons and the cron editor, Heartbeat, Persona, Memory and Connectors                                                                                                                                               |
| `code.visual.ts`          | A file in the Code view and its file finder                                                                                                                                                                            |
| `settings.visual.ts`      | Every Settings section a browser shows, at 1280×1100 so each shows its first screen                                                                                                                                    |
| `phone.visual.ts`         | The phone's own layouts, at 390×844                                                                                                                                                                                    |

Desktop screens are 1280×800, the config's viewport. The main views are captured in One Dark and GitHub Light (`inEachTheme`), and a few whose layout changes when wide (Home, a ticket beside its run details, the Board, a pull request's files) also at 1920×1200; the long tail is One Dark only. Baselines are named for their theme, like `one-dark-home.png`. Left out on purpose: Servers and Usage, whose demo figures follow the server's real clock; the terminal and browser panes, which need a live shell and the demo Chrome the suite doesn't start; and Settings' Mac app window, Background and macOS permissions sections, which need the Mac app itself.

To add a screen, add a test to the file for its area: open it with `visit`, wait for what makes it whole with a web-first assertion (a row, a heading, a checked radio), then call `capture` from [`screen.fixture.ts`](../../apps/app/e2e/visual/screen.fixture.ts) for the page or `capturePart` for a menu, dialog or toast. Import `test` and `expect` from that fixture too. Run `bun run e2e:visual:update` to make its baseline, open the PNG to check it shows what you meant, and commit it with the test.

macOS and Linux render fonts differently, so baselines are made and compared only in one container: the official `mcr.microsoft.com/playwright:v1.65.1-noble` image, pinned to the `@playwright/test` version, with Bun 1.4.4, as `linux/arm64`: native on Apple Silicon (Bun crashes under Docker's amd64 emulation) and on GitHub's `ubuntu-24.04-arm` runners. Chromium on amd64 can antialias text differently, so baselines from the two never mix. [`apps/app/e2e/container.ts`](../../apps/app/e2e/container.ts) builds it from [`apps/app/e2e/Dockerfile`](../../apps/app/e2e/Dockerfile), copies the files Git tracks or would track into it, installs for Linux, builds Storybook and runs Playwright on Bun. The container sees only that copy and one scratch folder, `test-results/container/`, so ignored files like `.env` and `.data/` stay out of its reach; the report, traces and, when updating, `apps/app/e2e/visual/__screenshots__/` come back through the scratch folder. Without Docker, `bun run e2e:visual` says so and skips; outside the container the visual tests skip with the same reason. Never commit baselines made anywhere else.

After an intended visual change, run `bun run e2e:visual`, open `playwright-report/e2e/index.html` to check each difference side by side, then run `bun run e2e:visual:update` and commit the changed PNGs with the change. A new story gets its baselines the same way. A change to the demo's data shows up in every capture that shows it, so renew them all and check each. The whole visual run, 240 captures with the stories, takes about five minutes in the container on an Apple Silicon Mac, four of them in Playwright. Upgrading Playwright means changing the image tag in `apps/app/e2e/Dockerfile`, `apps/app/e2e/container.ts` and the docs together, then updating every baseline.

### Determinism

A capture must come out the same on every run:

- **Fonts first.** Captures wait for `document.fonts.ready`.
- **No motion.** Screenshots disable CSS animations and transitions and hide the caret, and pages emulate reduced motion.
- **Fixed viewports.** 1280×800 for screens, 1920×1200 for wide ones, 1280×1100 for Settings, 800×600 for stories, 390×844 for the phone, all at a device scale factor of 1, in `en-US` and UTC.
- **One instant.** The demo seeds around `DEMO_NOW` and the page's `Date` is frozen there before it loads; timers still run.
- **Demo data only.** The demo seeds the same tickets, chats and repository each run, and its tickets and chats are idle before any test starts. It runs each ticket's scripted work to its end before starting the next, so they reach their states in the same order every run, and Needs you, which lists the longest waiting first, reads the same.
- **Captures leave the demo as they found it.** Opening a finished conversation would mark it seen and take it out of Needs you for every later test, so the fixture's pages are told the server didn't take it. A test that changes anything else, like the light theme or the collapsed sidebar, puts it back.
- **Loaded, in its theme.** A capture waits until the page draws in the saved theme and no skeleton bone is left in what it captures.
- **Mask only what still moves.** `screen.fixture.ts` masks `time` elements, dates the server stamped as it ran (like when a ticket started), Needs you's relative labels (`.home-row-meta`, `.needs-you-action`), the status line, usage limits and notifications; tests mask what only their view has, like temporary folders under the demo's HOME, a chat's generated key and when its diff was read. `screens.css` hides placeholders, since composers pick a random one, and gives the top bar's last Jira poll time a fixed width, so its mask is the same size whatever the server's clock reads. Mask a new live area rather than raising the comparison's tolerance.

### End-to-end CI

The [E2E workflow](../../.github/workflows/e2e.yml) runs `bun apps/app/e2e/container.ts --project=e2e` on every push to main, and `--project=visual` after it in the same pinned image when the run is started by hand (`workflow_dispatch`): a change to the UI has to renew its baselines, so comparing them on every push would fail more often than it would find anything. It uploads the report and traces as artifacts when either fails. Like Checks, it runs by itself only on a public repository; on a private one it is skipped unless started by hand.

## Performance

`bun run bench` measures a production build of this checkout in about three minutes, plus two and a half for the shift group, and writes one result, with the environment, commit, dirty flag, source fingerprint (tracked file names and contents), and every metric's kind and unit, to git-ignored `apps/app/perf/results/<sha>-<time>.json`. It runs only under Bun and stops everything it started.

1. **Micro**: every `*.bench.ts`, with [tinybench](https://github.com/tinylibs/tinybench), as the lower p50 of two rounds in microseconds, first, while the machine is quiet.
2. **Endpoints**: the requests behind the app's controls and page loads, answered by a fixture backend of the bench's own: a Bun process with a throwaway home and the test suite's guards ([`endpoint-backend.ts`](../../apps/app/src/build/bench/endpoint-backend.ts)), holding 300 chats with nine in ten archived, a 300-turn conversation and 300 to-dos in the profile's own kind of storage, and listing another instance that takes connections and never answers. Requests go straight to the API's handler, with no HTTP or browser between, so each number is the backend's own time: the median of 60 samples pooled over three rounds, after three warmups a round. Each has a budget.
3. **Frame**: the frame's own bench (`bun run --cwd apps/frame bench`) builds its page, serves it from the frame's stand-in Visor and drives it in the bench's Chrome on a CPU slowed six times, as on its board: the median of three morning reloads' first idle paint and photo, a tap's time to Today and the longest tasks, then the main-thread time an idle page spends on updates and the minute. The first paint, the tap and the longest tasks have budgets in [`frame.ts`](../../apps/app/src/build/bench/frame.ts), as endpoints do. It needs no app build and takes about fifteen seconds.
4. Builds the client, the server and visor into git-ignored `apps/app/perf/build/`, never `dist/` or a tracked path.
5. **Bundle**: each main page's first-load JS and CSS (the entry and its route files' static imports, from Vite's manifest), the ten largest chunks and the totals.
6. **visor**: `--version` and `managed services` (a JSON request) startup, the fastest of 27 runs after 3, in a throwaway HOME.
7. **Backend**: the backend daemon's cold start, as the Mac app starts it once its environment is the owner's, on the production build in a throwaway home and profile with a one-off port: the time from its process to its control socket answering, which is when the app opens its window, and then the first page the window loads. The first start creates the profile and is its own metric; the fastest of seven more that open it is `backend: start`. It runs the daemon's source, not the app's single bundle, so it shows the work a start does more than the app's exact module loading.
8. Starts `apps/app/src/dev-demo.ts --no-open --no-jira --port <port>` on a free loopback port, never 3141 or 3142, and waits for the owned child's readiness and checks its exit status. `apps/app/src/build/bench/production-preload.ts` swaps the demo's Vite dev server for the production build, so the demo itself doesn't change, and `--no-jira` keeps intake's polls out of the idle measurement. The demo gets the environment the app's backend launcher gives its server (`backendEnvironment`), so pages render with the React build the app ships with. Measuring waits until the demo has finished seeding.
9. **Server**: the demo's resident memory once it has seeded, then p50 and p90 of `/api/dashboard`, `/api/calendar/sources` and opening TEST-436's conversation, each pooling all 120 samples over three rounds of 40 requests after 10 warmups per round. Recurring stalls count toward the pooled percentiles.
10. **Render**: each main page's server render, the median time to the first byte and to the whole HTML pooling 60 samples over three rounds of 20 requests after 10 warmups per round.
11. **Cold loads**: `/chat`, `/development/TEST-436`, `/calendar`, `/settings` and `/code` in fresh contexts of a headless Chrome the bench launches through Playwright's library: LCP, script time, blocking time (the time past 50 ms in each long task), DOM nodes and JS heap after garbage collection. Then one page navigates through the main pages with the app's router for a warm-up round and ten more, and the bench reports how much the JS heap after garbage collection and Chrome's count of loaded resources grew over the ten. They catch leaks: a page's state, listener or unread fetch that outlives it. V8's optimized code grows the heap by a few MB too, so compare heap growth with the baseline, not zero.
12. **Shift**, once nothing in the demo runs: each page in [`shift-pages.ts`](../../apps/app/src/build/bench/shift-pages.ts) (the workspace's views, Bot's tabs, Servers and every Settings section) at 2576×1408, 1440×900 and a 390×844 phone, each size in its own fresh context of the bench's Chrome, side by side. Every API read but the session and settings, which the startup screen waits for, is held back until the loading state has been still for 600 ms, then let through at once. `shift: <page> <size>` is Chrome's layout shift score from first paint until the page settles, with a budget per page and size in that file, and `shift: <page> <size> parts moved` counts the page's named parts (the top bar's chips, the sidebar's sections, the header, the toolbar, the first rows) that moved, resized or only showed once the data arrived. A skeleton that holds its content's place scores 0 on both. `bun run bench:shift` measures the same pages and writes a screenshot of each state and a table of every part's place before and after (see [bench](bench.md#layout-shift)).
13. **Streaming**, once nothing in the demo runs. The bench fails if tickets or chats are still running after the 180-second settling deadline. Two new chats each get ten short follow-ups, and the bench takes the median size of the whole dashboards the dashboard stream sends meanwhile. How many it sends isn't a metric: the stream coalesces updates per 150 ms tick, so the count moves 10-20% with timing. Then each chat asks three times to "explain it at length", which the scripted model answers with a fixed reply of about 5 KB at a steady token rate, and the bench takes the median of the six replies' conversation stream bytes and patches, React commits and commits per second, and then the demo process's resident memory. A stand-in React DevTools hook added only to the bench's page counts the commits; app code has no profiling. The conversation's timed agent refreshes, which idle traffic covers, aren't counted. The short replies' own patches aren't metrics: whether one lands in one 150 ms stream update or two depends on timing, so they move 10% between runs.
14. **Idle**: 20 seconds of the dashboard stream and an open conversation's, as bytes per minute.

The bench's preload makes the demo run a full garbage collection and report its own resident memory (`process.memoryUsage().rss`) when the bench asks, so the number follows what the demo keeps rather than when its collector last ran; on macOS, `ps` reads less when the system compresses idle pages.

Demo startup and settling allow 180 seconds, stream quiet allows 90 seconds, page load allows 60 seconds and DOM settling allows 30 seconds. These fixed deadlines prevent nightly hangs. Dirty state, load and source changes are annotations; staging or untracked files do not change the source fingerprint, and a changing tree never discards measured results.

Cold loads fail on navigation errors, load deadlines, missing app selectors (`.app-shell` or `.settings-page`) and DOM settling deadlines. Cold loads take the median of five loads of each page. Only fixed costs use the lowest-round approach: micro takes the lower round p50, and visor and backend startup take the fastest start.

| Command                                            | Does                                                                                                                                                                               |
| -------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `bun run bench --compare`                          | Compares with the committed `apps/app/perf/baseline.json`.                                                                                                                         |
| `bun run bench --compare <file or ref>`            | Compares with a result file, or the newest result in `apps/app/perf/results` measured at a Git ref.                                                                                |
| `--only <groups>`                                  | Measures only some of `micro,endpoints,frame,bundle,visor,backend,server,loads,shift,stream,idle`, and writes a result file. It also supports `--record`.                          |
| `--no-fail`                                        | Reports regressions without failing.                                                                                                                                               |
| `--record [--history <file>]`                      | Records one run in `~/.local/share/pi-bench/history.sqlite`, or the file given.                                                                                                    |
| `bun run bench:micro`                              | Runs only the microbenchmarks and prints tinybench's table.                                                                                                                        |
| `bun run bench:baseline [--runs N]`                | Writes the medians of the newest N full runs of one commit, 3 by default, to the baseline. Dirty state and load are warnings. All runs must share a commit and source fingerprint. |
| `bun run bench:report [--last N] [--history file]` | Prints the last N recorded runs, 10 by default, with a sparkline per metric.                                                                                                       |

Results carry a measurement contract version. Comparisons warn about environment and contract changes, compare matching metric kinds and units, and list changed kinds or units as not comparable. Baseline aggregation requires matching contracts and metric metadata. Duplicate names, empty measurements and invalid inputs exit 2. Missing required baseline metrics fail comparison, including missing metrics within groups selected by `--only`. Ranked metrics such as the ten largest bundle chunks carry `optional: true`; missing optional metrics are reported as gone without regressing. A baseline measured on the machine that runs the nightly gives more useful timing comparisons there.

A comparison prints the earlier value, the new one and the change for every metric. It exits 1 when any metric got worse by more than its tolerance: the larger of a relative and an absolute allowance for its kind, in `KINDS` in [`apps/app/src/build/bench/metrics.ts`](../../apps/app/src/build/bench/metrics.ts). Tolerances live only there, so a baseline holds only measurements.

| Kinds                                | Tolerance                                                |
| ------------------------------------ | -------------------------------------------------------- |
| Bundle bytes                         | Exact, with 1 KB to spare                                |
| DOM nodes                            | 2.5%, at least 25 nodes                                  |
| Stream bytes and patches             | 10%, at least 512 bytes or 2 patches                     |
| React commits and commits per second | 15%, at least 4 commits or 1 per second                  |
| JS heap                              | 10%, at least 1 MB                                       |
| Resident memory                      | 10%, at least 16 MB                                      |
| Retained resources                   | At least 5 more                                          |
| Timings                              | 20%, at least a floor between 0.5 µs and 100 ms per kind |
| Endpoint timings                     | 20%, at least 1 ms, and never past the budget            |

An endpoint timing also has a budget, in `ENDPOINT_BUDGETS` in [`endpoints.ts`](../../apps/app/src/build/bench/endpoints.ts): the most the request may take whatever the baseline holds, set at several times what it should cost. A comparison fails a timing past its budget, marks it `OVER BUDGET`, and does so for a metric the baseline doesn't have yet. `bun run bench --only endpoints` needs no build and takes about fifteen seconds. Raise a budget only for work the answer needs.

Prove a performance change with `bun run bench --compare`; `--only` measures just the part you changed, faster. Comparisons warn about differences in platform, architecture, CPU model, core count, and Bun version; baseline aggregation still requires them to match. Hostnames are informational. `--baseline <path>` selects the baseline for both commands. For timing comparisons, prefer the same environment: `apps/app/perf/baseline.json` names the machine and how many runs it is the median of. After an intended change, such as a new dependency, commit it, run `bun run bench` three times, then `bun run bench:baseline`, and commit the new baseline so its diff shows what moved. `bench:baseline` prints each metric's spread across the runs beside its tolerance; a metric marked `tight` or `NOISY` uses half or more of its tolerance for noise, so make its measurement quieter before relying on it. Other work on the machine, like another checkout's tests, makes every timing noisy: the bench samples the load average through each run, warns when it passes the core count, records the highest in the result, and `bench:baseline` lists it per run, so rerun on a quiet machine.

Timings are too noisy to gate on, so sizes guard first loads instead: the desktop stage's client build fails when one chunk passes 500 kB, or when a main page's first-load JavaScript passes its budget in [`first-load-budget.ts`](../../apps/app/desktop/first-load-budget.ts), naming the page, its size, its budget and the new or grown chunk. `first-load-budget.build.test.ts` makes the same client build with the same check in about two seconds, so `bun run test:affected` catches a page over its budget before it fails an install. The budgets sit a few percent above what each page loads; raise one only for code the page needs before it renders.

### Work counts

What a request makes the server do is counted in the ordinary bun tests, since a count doesn't move with the machine's load and a timing does. [`work-count.fixture.ts`](../../apps/app/src/server/work-count.fixture.ts) opens a fixture application behind the real API with its storage, settings and subprocesses counted; `work(run)` gives the storage calls by method, the rows its scans returned and the programs started. The `*.work-count.test.ts` files beside each feature's routes assert the amount, not the time: a control starts no program, a list reads the same at 3 rows as at 12, a conversation opens by one page however long it is. [`view.work-count.test.ts`](../../apps/app/src/server/dashboard/view.work-count.test.ts) shows the pattern, with `setSystemTime` to move past a reuse window. A cost a route still has is written as `it.failing` with a comment naming the finding, so the suite passes today and fails as soon as the fix lands without the test being switched on.

### Microbenchmarks

Put a `<module>.bench.ts` beside the code it measures. It exports `benchmarks`, a record of functions named `area: what` that return what they compute, with inputs built once outside them. A function that returns a promise is timed until it settles, as `code: empty folders in a 3,000-folder tree` is; a bench that builds files removes them when it exits. Bench files aren't tests: `bun test` doesn't run them, and Fallow keeps them out of health metrics.

### Nightly on a quiet machine

Use `bun run bench:nightly [--baseline <file>]` as the Visor cron entry point; the default is `apps/app/perf/baseline.json`. It runs a full comparison with SQLite recording, emits nothing for `ok` without warnings, prints compact regression evidence or a warning otherwise, and exits 0 for reported outcomes. Environment and contract differences are warnings; busy machines never hide measured regressions. The chat output is capped at 6,000 characters and ends with the path to a full report beside history, including the complete demo startup log. History defaults to `~/.local/share/pi-bench/history.sqlite`; `--history <file>` overrides it.

See the [bench README](bench.md) for every metric, baseline setup, nightly output, SQLite schema and Grafana units. `bun run bench:report` reads the recorded trends.
