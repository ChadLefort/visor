# Monorepo

Visor is a single Bun workspace with one lockfile and root-level checks. `apps/` holds standalone deliverables and `packages/` holds shared libraries.

## Layout

- Apps import packages, never other apps (only tests and fixtures may load another built app). Packages never import apps.
- `apps/app` is the dashboard, the server, and the Linux desktop app; root scripts delegate to it.
- `apps/app/desktop/windows` is the Windows app, an Electrobun project of its own that runs the terminal build in WSL. See [Windows](windows.md).
- `apps/cli` is the `visor` CLI (`apps/cli/tooling` + `packages/cli-shared`). See [CLI internals](cli.md).
- `apps/browser-extension` is the Chrome MV3 extension, importing only shared schemas and small UI controls.
- `apps/frame` holds the `/frame/` wall-frame page for Chrome 106 WebView (budgets in `build/bundle.test.ts`) and its Kotlin app in `android/` ([README](../../apps/frame/README.md)).
- `apps/home-assistant` holds the Home Assistant integration and Voice PE firmware with no workspace imports.
- `apps/push-relay` is the stateless Cloudflare Worker that signs iPhone pushes and delivers them to APNs. See [Notifications](ios-app.md#notifications-and-the-live-activity).
- `apps/ios` is the native SwiftUI iPhone app and `apps/macos` the native Mac app, each its own Xcode project outside the Bun workspace. Neither reads the other's files. The Mac download is `apps/macos` with the backend from `apps/app` inside. See [iOS app](ios-app.md).
- `packages/apple` holds the Swift both build: `VisorKit` (the client, its models and rules, no views), `VisorUI` (views and state), `VisorLook` (the colors and marks the phone's widgets draw with too), `GhosttyVT` and `WhisperCore`. It has no `package.json`.
- `apps/site` is the Astro marketing site and Starlight docs. See [Marketing site](#marketing-site).
- The root holds the lockfile, `bunfig.toml`, Fallow/React Doctor/Playwright configs, docs, and repo-wide `tooling/`. Per-app build tooling stays in the app (like `apps/app/src/build`).
- Run tests from the repo root because Bun reads `bunfig.toml` from cwd (`apps/app/bunfig.toml` repeats `env = false` for app scripts).
- All tsconfigs extend `tsconfig.base.json`. An app maps `~/` to its own `src` (`apps/app`, `apps/cli`, `apps/site`). TypeScript runs type-checking only.
- An import climbs at most one `../`, which `bun run lint` enforces. Deeper imports inside an app's `src` go through `~/`. Code another workspace compiles as source, like `packages/cli-shared` inside the CLI, names itself by package (`@visor/cli-shared/...`), because `~/` there would mean the compiling app's `src`. Anything outside the importer's own `src` is imported by package name (`@visor/app/perf/baseline.json`).

## Packages

Packages export TypeScript source directly with no build step.

| Package                                                          | Contents                                                                                   | May import                                   |
| ---------------------------------------------------------------- | ------------------------------------------------------------------------------------------ | -------------------------------------------- |
| [`@visor/shared`](../../packages/shared/README.md)               | Client/server types, schemas, and rules (no React)                                         | npm only                                     |
| [`@visor/frame-shared`](../../packages/frame-shared/README.md)   | What the server, web settings, iPhone app and the wall frame's clients agree on (no React) | shared                                       |
| [`@visor/antigravity`](antigravity.md)                           | Antigravity ACP agent relay, session runner, and turn tool (no React)                      | shared, frame-shared                         |
| [`@visor/brand`](../../packages/brand/README.md)                 | the mascot, palette, wordmark, and brand asset renderers (no React)                        | shared, frame-shared, antigravity            |
| [`@visor/ui`](../../packages/ui/README.md)                       | Controls, overlays, commands, keymap, Vim, themes, styles, API helpers ([UI](ui.md))       | shared, frame-shared, antigravity, brand     |
| [`@visor/testing`](../../packages/testing/README.md)             | Shared test utilities (tests and test tooling only)                                        | shared, frame-shared, antigravity, brand, ui |
| [`@visor/editor`](../../packages/editor/README.md)               | In-app editor and Code view                                                                | shared, frame-shared, antigravity, brand, ui |
| [`@visor/design-system`](../../packages/design-system/README.md) | Tokens, brand book, guidelines, and logos (readable anywhere)                              | nothing (tooling: shared, ui)                |
| `@visor/app`                                                     | Everything else                                                                            | all of the above                             |
| [`@visor/cli-shared`](../../packages/cli-shared/README.md)       | Commands and TUI of the `visor` CLI, which only CLIs import                                | shared, brand                                |

- `tooling/lint/package-boundaries.test.ts` enforces this table, blocks package imports into `apps/app/src/`, checks declared npm deps, and blocks shipping code from importing `@visor/testing`.
- Export only cross-package entrypoints in `package.json`; use relative imports internally. `@visor/editor` exposes internal test helpers to app tests via one `testing/*` export.
- `bun run brand:build` generates committed brand files, verified by `bun run brand:check` (in `bun run check`). `MascotMark` stays in `@visor/ui` because it uses theme tokens.
- Group code by feature, drop redundant directory prefixes from filenames, and avoid generic `utils` or `helpers` directories.
- Prefer maintained packages for generic problems, pin exact versions for new dependencies, and watch client bundle size.

## Server conventions

### HTTP and wire data

- [`apps/app/src/server/api/api.ts`](../../apps/app/src/server/api/api.ts) is the Hono composition root behind TanStack Start's `/api/$` route, owning admission limits, aborts, and shutdown drain. [`apps/app/src/lib/http`](../../apps/app/src/lib/http) provides HTTP helpers and imports no feature code beyond types.
- Preserve middleware order (logging, security headers, MCP and local launch, Host, routes other sites may call, foreign Origin, keyed routes, full Origin check, frame and sign-in/out, owner session) and central error handling. [`request-policy.ts`](../../apps/app/src/server/auth/request-policy.ts) owns Host, Origin, and Sec-Fetch-Site rules; [`keyed-routes.ts`](../../apps/app/src/server/api/keyed-routes.ts) mounts key-authenticated routes.
- Each feature's `route.ts` mounts full paths under `/api` so clients always use `hc<FeatureApp>('/api')`. Inject narrow services only, never `Application`.
- Validate HTTP, linked-instance, and URL data with `zod/mini` schemas in `packages/shared`, deriving types via `z.infer`.
- Use [shared middleware](../../apps/app/src/lib/http/middleware.server.ts) (`jsonBody`, `parsedBody` with byte limits, `queryOf`, `paramOf`, `c.req.valid`, and `requestContext(c)` for aborts).
- Read external bodies with [`readBounded` or `readBoundedJson`](../../packages/shared/src/bounded-body.ts), never `response.json()`, `.text()` or `.arrayBuffer()`. Responses from in-process handlers like better-auth's, and from the device hub Visor starts on loopback, are exempt.
- Wrap long-lived streams in [`ownStream` or `ownedEventStream`](../../apps/app/src/lib/http/response.server.ts) so they close on session end, abort, or sign-out. Call `stillSignedIn` after slow reads like the body, and add `signedInAfter` to a route whose own work is slow, so a sign-out meanwhile hides its answer.
- Use literal paths and plain `:params` (regex params break typed `hc` and Hono routing), and return `c.json` for typed clients. Schema-check linked-instance responses via `request` or `post`.

### Data and runtime

- Only [`owned-store.ts`](../../apps/app/src/server/database/owned-store.ts) opens and locks the app SQLite database. Use Drizzle for app tables and reserve raw SQL for migrations, setup, and backups ([migration workflow](testing.md#database-migrations)).
- Access Pi Durable tables only through its APIs. Register tools and prompt sections in `apps/app/src/server/runtime/extensions.ts`, deferring seldom-used tools behind `tool_search` with a prompt summary.

### Error reports

Error reporting is opt-in to Sentry. [`apps/app/src/server/error-reports`](../../apps/app/src/server/error-reports) owns activation logic; `@visor/shared/error-reports/error-reports` owns client status shapes and scrubbing.

- **Activation and DSNs.** `status.ts` decides activation from local `errorReports`, blocked whenever `DO_NOT_TRACK` or `DISABLE_ERROR_REPORTING` is truthy (not empty, `0`, or `false`). Release builds like `0.1.0 (abc123)` use `addresses.ts` DSNs; `VISOR_SENTRY_DSN_SERVER`, `_WEB`, `_IOS` and `_MAC` override them (and are the only DSNs used from source; dev/tests set none).
- **Client status and lazy load.** `GET /api/error-reports` returns `unavailable`, `blocked` (with env var name), `off`, or `on` with each client's DSN. Page `connect-src` allows the web DSN origin when possible so toggling needs no reload.
- **Lazy imports.** Keep `@sentry/*` out of the first load and out of a backend that doesn't report. `apps/app/src/server/error-reports/runtime.ts` imports `@sentry/bun` dynamically. In the web app, `ErrorReportsGate` loads `ErrorReports` only when the owner's setting is on, so `web/error-reports/reporter.ts` behind it imports `@sentry/browser` as usual. Never import `@sentry/*` elsewhere.
- **Scrubbing.** Reporting sends errors (and backend run spans) with no profiling, sessions, breadcrumbs, default integrations, or web tracing. `beforeSend` runs `scrubReport`, dropping request/user/machine/transaction/breadcrumbs, scrubbing quoted text, links, emails, IP addresses, paths, filenames, host names, ticket keys and secrets to 200 chars (`MESSAGE_RULES`), and keeping script paths only on web frames.
- **Shared rules and singleton.** iOS shares `MESSAGE_RULES`, `KEPT_CONTEXTS` and the settings' `ERROR_REPORT_FACTS` via `contract.json` (`error-report-scrub.fixtures.json`). One reporter lives on `globalThis` across daemon and server bundles; `createErrorReports` reads env once at startup.
- **No IP inference.** Clients send `infer_ip: never` so Sentry never geolocates IPs before scrubbing. JS clients pass `REPORT_DATA_COLLECTION`, backend `transport.ts` injects `infer_ip` (plus `infer_user_agent` on spans), and iOS sets `sendDefaultPii = false` (tested against the real SDKs in `transport.test.ts` and `web/error-reports/reporter.test.ts`).
- **Backend run stats.** `run-stats.ts` (`createRunStatsExtension`, wired in `runtime/extensions.ts` with `ownToolNames`) emits Sentry spans directly. Visor tools report by name; MCP tools report as `mcp` so private names never leak.
- **Span hooks and filtering.** Hooks record model/provider from `afterResponse` (reached by every provider), tools via `beforeTool`/`afterTool`, and run boundaries via `observeRunEnds` on `pi.live` (`aborted`/`reset` aren't failures; `runFailure` binds to its first input). `tracing.ts` samples only `gen_ai` ops and `scrubSpan` keeps only span name plus 5 `gen_ai` attributes (operation, agent, model, system, tool name), never prompts, replies, args, results, or tokens. `harness.ts` `onReport` tags logs with `model` and `provider`.
- **Source maps and dSYMs.** Release builds upload via a signed-in local `sentry` CLI (`sentry auth status`), logging and continuing if unavailable (no tokens in repo/env; dev/test skip):
  - **Web (`chad-lefort/visor-web`).** On clean commits, `desktop/stage.ts` emits hidden source maps, `desktop/sentry-upload.ts` injects debug IDs (after first-load budget checks) and uploads `--release visor@<version> (<commit>)`, and `removeSourceMaps` deletes all `.map` files before packaging. Inspect with `sentry sourcemap resolve <directory>`.
  - **iPhone (`chad-lefort/visor-ios`).** Release builds emit `dwarf-with-dsym`; upload after archiving with `bun run ios:dsyms <dSYMs directory or build products>`.
  - **Native Mac app (`chad-lefort/visor-mac`).** The same command with `--mac`, which `bun run release:mac` runs after it builds the DMG.
  - **Backend (`visor-server`).** Not uploaded because Vite minifies before Bun rebundles without reading Vite's map.
- **Usage stays out.** `usage-history/private-failure.ts` replaces any error from reading usage with one that has only its kind, code and stack frames, and usage code logs error codes, never errors, paths or names. `usage-history/privacy.test.ts` plants a secret in logs, projects and linked answers and fails if a log line or report holds it.
- **Adding capture points.** Server calls `logger.error` or `logger.fatal` with `{ error }` (sends template and `Error` only); web adds capture points in `web/error-reports/reporter.ts`. See [iOS error reports](ios-app.md#error-reports).

### New versions

[`apps/app/src/server/new-release`](../../apps/app/src/server/new-release) asks GitHub for the latest release once the listener is up and once a day, and compares it with the running build. Clients never ask: the answer is the dashboard's `newRelease`, pushed over its stream, and the control socket's `new-release` for `visor durable status`. `runtime.server.ts` passes `releases` only for a build with a recorded version outside a VM, so checkouts, tests and the demo never ask. The setting is the local `releaseCheck`.

The same directory holds how a Visor updates itself:

- `installed-as.ts` says how the running Visor was installed, and so whether it can update itself (`updateItself`) or only name a command. The ways are `homebrew.ts`, `terminal-download.ts`, `windows-app.ts` and `linux-package.ts`.
- `updater.ts` is one machine's own update. It always asks GitHub for the latest version, whoever started it, and refuses anything that isn't newer.
- A way gets everything ready while Visor runs, then calls `swap`. `local-backend/restart.ts` drains the backend, runs the swap while nothing of it is open, and starts again with `execve`. A swap that failed starts the old version, which gets the reason in `VISOR_FAILED_UPDATE`.
- `group-update.ts` runs **Update all** on the instance someone pressed it on, so closing the page doesn't stop it. Clients read `/api/updates` and show each machine's `note` and `progress` as they are, and its `summary` once the run is over. This instance restarts last and forgets the run, so `run-summary.ts` works that out from the versions the machines are on.
- A way reports the step it's at with `report`, and `update-steps.ts` turns that into the note and the bar. Only the download has a percentage, counted in bytes. Homebrew doesn't say how far it is, so `homebrew.ts` reads the size of the `.incomplete` file in its cache. The Windows app sends its percentage through the hold, into `.update-progress` in the distro.
- Windows is the exception. There the backend only writes a word into a named pipe that the Windows app reads, and the app does the rest ([Windows](windows.md#updating)).

### Processes and safety

- `Bun.spawn` and `Bun.which` miss variables loaded later by the owner's shell. Run processes via [`processes/capture.ts`](../../apps/app/src/lib/processes/capture.ts) or pass `env: process.env`, and resolve binaries with `which` from [`processes/search-path.ts`](../../apps/app/src/server/processes/search-path.ts).
- [Pass fixture binary paths in tests](testing.md#how) instead of mutating PATH.
- Keep execution and credentials server-only. Log via LogTape (`getLogger(['visor', 'feature'])`) without tokens, request bodies, or file contents; only human-facing CLI output may use `console`.
- Only `app.chats.createChat` (`POST /api/chats`) may start a chat outside configured projects, via `ownerDirectory` (`checkOwnerDirectory` in `apps/app/src/server/directories/owner-directories.ts`). It allows real paths only, and blocks home, its ancestors, Visor's profile, system directories, `~/Library` and hidden directories in home. Agent tools, crons, Discord, and linked instances stay inside projects and worktrees.
- Require auth before binding beyond loopback, and serve/search only FFF-indexed files so Git-ignored files stay hidden ([sandbox behavior](https://visor.chadlefort.com/docs/using/agent-tools/#sandbox)).

## CLI boundaries

- The app and other packages never import `apps/cli` or `@visor/cli-shared`. The CLI imports only `packages/shared`, `packages/brand`, and `packages/cli-shared` ([shared implementation](cli.md#shared-implementation)).
- `packages/shared/src/cli/managed-protocol.ts` owns managed schemas ([managed commands](managed-protocol.md)).
- Visor runs its checkout binary, `Resources/app/bin`, or `VISOR_CLI_PATH`, never PATH. Rebuild after CLI changes ([build and install](cli.md#build-and-install)).

## Marketing site

[`apps/site/README.md`](../../apps/site/README.md) covers site dev (Astro static site with Starlight docs at `/docs`).

- `bun run site:dev` runs on port 3180, and `bun run check` runs `bun run site:typecheck`. Root `build` and `typecheck` skip the site because deploy machines don't serve it and Astro requires AVX.
- `tooling/lint/package-boundaries.ts` restricts site imports to `@visor/design-system`, `@visor/ui`, `@visor/brand`, `@visor/shared`, `@visor/frame-shared`, and its own packages, plus `@visor/testing` in tests.
- Commit encoded web media under `apps/site/src/media`, or `apps/site/public/clips` for the clips in the docs; keep masters out of Git. Deploy manually to Cloudflare (`apps/site/wrangler.jsonc`) with `bun run site:deploy` or the manual Site workflow.

## Chrome extension

See [`apps/browser-extension/README.md`](../../apps/browser-extension/README.md) and the [user guide](https://visor.chadlefort.com/docs/using/browser-extension/). `bun run extension:build` fails on React Compiler diagnostics, and root `typecheck`, `check`, and `build` include it. Pairing uses a one-time code from **Settings > Browser extension** to issue a revocable capability bound to the extension's exact origin.

## How the editor reaches the app

The editor never imports the app. `EditorHost` (`packages/editor/src/host.tsx`) receives agent actions and app components (comments, diffs, Markdown, Code views) lazily from `apps/app/src/web/code/editor-host.ts`. `PreferencesProvider.tsx` supplies preferences with app-owned storage keys; agent glue, comment delivery, and leader keys stay in the app, and backend code stays in `apps/app/src/server/code`.

Future split candidates (connectors, demo, local backend, desktop, GitHub/Jira panels, settings, workflow) are deferred. Do not move code toward them during unrelated work without rechecking the dependency graph.
