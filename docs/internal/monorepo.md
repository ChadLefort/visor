# Monorepo

Visor is one Bun workspace with one lockfile and root-level checks. `apps/` holds what ships on its own and `packages/` holds libraries.

## Layout

- Apps import packages, never other apps. Only tests and fixtures may load another app as it ships. Packages never import apps.
- `apps/app` is the dashboard, server and desktop app. Root scripts delegate to its scripts.
- `apps/cli` is the `visor` CLI, built by `apps/cli/tooling`, on `packages/cli-shared`. See [CLI internals](cli.md).
- `apps/browser-extension` is the Chrome MV3 page-capture extension. It imports shared schemas and small UI controls, never app or CLI modules.
- `apps/frame` is the wall photo frame: the `/frame/` page for its Chrome 106 WebView (budgets in `build/bundle.test.ts`) and the Kotlin app in `android/`. It imports packages only. See [its README](../../apps/frame/README.md).
- `apps/home-assistant` holds the Home Assistant integration and Voice PE firmware, and imports nothing from other workspaces.
- `apps/site` is the Astro marketing site and docs. See [Marketing site](#marketing-site).
- The root holds the lockfile, `bunfig.toml`, Fallow, React Doctor and Playwright config, the docs, and `tooling/` for repository-wide checks. An app's own build tooling stays in the app, like `apps/app/src/build`.
- Bun reads `bunfig.toml` only from the working directory, so run tests from the root. `apps/app/bunfig.toml` repeats `env = false` for the app's scripts.
- Everything extends `tsconfig.base.json`; `apps/app/tsconfig.json` adds the `@/` alias for `apps/app/src`. TypeScript only checks types.

## Packages

Packages are TypeScript source with no build step. Each has a README.

| Package                                                          | Holds                                                                                                 | May import                        |
| ---------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------- | --------------------------------- |
| [`@visor/shared`](../../packages/shared/README.md)               | Types, validation and rules for server and client. No React                                           | npm only                          |
| [`@visor/brand`](../../packages/brand/README.md)                 | Sentinel, palette, wordmark, and the renderers and templates for every committed brand file. No React | shared                            |
| [`@visor/ui`](../../packages/ui/README.md)                       | Controls, overlays, commands, keymap, Vim, themes, styles, API helpers. See [UI](ui.md)               | shared, brand                     |
| [`@visor/testing`](../../packages/testing/README.md)             | The test harness. Tests and test tooling only                                                         | shared, brand, ui                 |
| [`@visor/editor`](../../packages/editor/README.md)               | The in-app editor and code view                                                                       | shared, brand, ui                 |
| [`@visor/design-system`](../../packages/design-system/README.md) | Tokens, the brand book, guidelines and logos. Data, readable from anywhere                            | nothing (its tooling: shared, ui) |
| `@visor/app`                                                     | Everything else                                                                                       | all of the above                  |

- `tooling/package-boundaries.test.ts` enforces the table, imports from a package back into `apps/app/src/`, and npm imports a manifest doesn't declare. Nothing that ships may import `@visor/testing`.
- `exports` lists only what other packages import. The editor exposes the rest to the app's tests and fixtures through one `testing/*` entry. Inside a package, imports are relative.
- `bun run brand:build` writes every committed brand file, and `bun run brand:check`, part of `bun run check`, fails when one drifts. `SentinelMark` stays in `@visor/ui` because it draws in theme tokens.
- Organize by feature. Drop redundant folder prefixes from file names and avoid `utils` or `helpers` folders. Build and quality tooling goes in `tooling/`, `apps/app/src/build` or a package's own `tooling/`.
- Prefer maintained packages for generic problems, pin exact versions for new dependencies, and check client bundle size.

## Server conventions

### HTTP and wire data

- [`apps/app/src/server/api.ts`](../../apps/app/src/server/api.ts) is the composition root, one Hono app behind TanStack Start's `/api/$` route. Keep its admission limit, aborts and shutdown drain. [`apps/app/src/lib/http`](../../apps/app/src/lib/http) is the toolkit features import, and it imports no feature code beyond types.
- Middleware order is logging, security headers, Host checks, keyed routes, Origin checks, sign-in and sign-out, then the owner's session. Keep it and the central error handler; don't repeat those checks in features. [`request-policy.ts`](../../apps/app/src/server/auth/request-policy.ts) is the one Host, Origin and Sec-Fetch-Site policy, and [`keyed-routes.ts`](../../apps/app/src/server/keyed-routes.ts) mounts key-authenticated routes.
- Each feature's `route.ts` owns its full paths under `/api`, so a client is always `hc<FeatureApp>('/api')`. The root passes a feature the narrow services it needs, not `Application`.
- Validate HTTP, linked-instance and URL data with `zod/mini` schemas in `packages/shared`, and derive types with `z.infer`.
- Use [the shared middleware](../../apps/app/src/lib/http/middleware.server.ts): `jsonBody` and `parsedBody` with a byte limit, `queryOf` and `paramOf`, reads through `c.req.valid`, and `requestContext(c)` for aborts.
- Read another process's body with [`readBounded` or `readBoundedJson`](../../packages/shared/src/bounded-body.ts), never `response.json()`.
- Long-lived streams use [`ownStream` or `ownedEventStream`](../../apps/app/src/lib/http/response.server.ts), so they end with the session, request or sign-out.
- Call `stillSignedIn` after slow work so a sign-out wins.
- Use literal paths and plain `:params`; regex params break typed `hc` and Hono's matching. Return `c.json` so types reach the client.
- Responses from other instances still need schema checks through `request` or `post`.

### Data and runtime

- Only [`owned-store.ts`](../../apps/app/src/server/database/owned-store.ts) opens the app's SQLite file and holds its lock. Use Drizzle for app tables. Raw SQL is for migrations, connection setup and backups. Follow the [migration workflow](testing.md#database-migrations).
- Reach Pi Durable's tables only through its APIs. Register tools and prompt sections in `apps/app/src/server/runtime/application.ts`. Seldom-used tools are deferred behind `tool_search`, with a prompt section saying they exist.

### Error reports

Reports are opt in and go to Sentry. [`apps/app/src/server/error-reports`](../../apps/app/src/server/error-reports) owns the decision, and `@visor/shared/error-reports` owns what clients are told and the scrub every report goes through.

- `status.ts` is the one place that decides. The `errorReports` setting (local, unset is off) turns reports on, and `DO_NOT_TRACK` or `DISABLE_ERROR_REPORTING` set to anything but empty, `0` or `false` turn them off whatever it says. `addresses.ts` holds Visor's own Sentry addresses for the server, web and iOS, which only a release build (a described build like `0.1.0 (abc123)`) uses. `VISOR_SENTRY_DSN_SERVER`, `_WEB` and `_IOS` replace them, and a run from source uses only those. Tests and development set none, so nothing sends.
- `GET /api/error-reports` tells web and iOS `unavailable`, `blocked` (naming the variable), `off` or `on` with their own address. They never read the variables or keep an address. The page's `connect-src` names the web address's origin whenever reports could be on, so turning them on needs no reload.
- Sentry's code loads only in `reporter.ts` and `web/error-reports/reporter.ts`, through a dynamic import once the answer is `on`, so a user who never opts in never loads it. The caller of `apply` names the loader, which keeps the Sentry import out of the Mac window's bundle. Don't import `@sentry/*` anywhere else.
- Errors, and on the backend the run stats below: no profiling, sessions or breadcrumbs, no tracing but those spans (the web has none), no default integrations, and `beforeSend` runs `scrubReport`. It drops the request, user, machine name, transaction and breadcrumbs, and takes quoted text, links, paths, file names and secrets out of every message and cause, cut to 200 characters (`MESSAGE_RULES`). A page's frames keep only the path of their script. The iPhone runs the same message rules from `contract.json`, and `error-report-scrub.fixtures.json` holds the cases both suites read. One reporter lives on `globalThis`, since the daemon and the server bundle each load the module. `createErrorReports` reads the environment once at start, for the clients' answer, the page's `connect-src` and the reporter alike.
- No client may infer an IP address, and so a city, from the connection a report arrives on, since Sentry derives the geography before its own scrubbing drops the address. The browser SDK says so (`sdk.settings.infer_ip: never`) only when `dataCollection.userInfo` is off, and its default is on, so both JavaScript clients pass `REPORT_DATA_COLLECTION`. The backend's SDK sets nothing for errors or spans, so `transport.ts` adds `infer_ip: never` to each event and the same, with `infer_user_agent`, to each span container on the way out. The iPhone gets `never` from `sendDefaultPii = false`. `transport.test.ts` and `no-ip-inference.test.ts` read the envelopes the real SDKs build.
- Run stats are spans Visor starts itself through Sentry's public API, since Pi Durable's own integration needs a bundler plugin or a preload. `run-stats.ts` holds `createRunStatsExtension`, built in `runtime/extensions.ts` with `ownToolNames`, which reports a tool by its name only when one of the extensions Visor builds defines it, and as `mcp` otherwise, so an MCP server's and tool's names, which can name an employer, never leave. The extension's whose Pi Durable hooks see a run's first response (the model and provider, from `afterResponse`, which every provider reaches, unlike `beforeProviderRequest`) and each tool's `beforeTool` and `afterTool`, and `observeRunEnds`, a commit observer on each conversation's `pi.live` document. A commit that sets `run` starts a run's span, and the span ends when the run's first input is no longer the run's, which is how every run ends and how one hands over to the next queued one in a single commit. A run stopped (`aborted`, `reset`) isn't failed; a `runFailure` counts only against the run whose first input it names. The reporter's `startSpan` returns nothing while reports are off, so the hooks do nothing then. `tracing.ts` holds the sampler, which samples only `gen_ai` operations and turns every other trace down, and `scrubSpan`, which keeps a span's name and five `gen_ai` attributes (operation, agent, model, system, tool name) beside Sentry's own and drops the rest, token counts and message content included. Never read a prompt, reply, argument or result in the hooks. `harness.ts`'s `onReport` adds `model` and `provider` to the log record, and the sink turns them into tags. A run that started before reports were turned on makes no spans, and the next one does.
- Readable stacks come from uploads the release tooling makes with the owner's own `sentry` CLI, so no token lives in the repository or the environment. Each upload happens in one place, only when the CLI is installed and signed in (`sentry auth status`), and otherwise logs one line and the build goes on: a build never fails because of Sentry. Dev and test builds never upload.
  - **Web** (`chad-lefort/visor-web`): `desktop/stage.ts` builds the client with hidden source maps, then `desktop/sentry-upload.ts` runs `sentry sourcemap inject` and `sentry sourcemap upload --release visor@<version> (<commit>)`, the string the backend sends as the release. Only a build of a clean commit uploads. Whatever happens, `removeSourceMaps` then deletes every `.map` before packaging, and staging fails if one is left. Injecting adds a debug ID comment to each script, after the first-load check, so shipped scripts are a few hundred bytes larger than the budget measured. `sentry sourcemap resolve <folder>` shows each script's map and ID.
  - **iPhone** (`chad-lefort/visor-ios`): the Release configuration already builds dSYMs (`dwarf-with-dsym`). Nothing in the repository builds a Release app or archive, so after one, run `bun run ios:dsyms <the archive's dSYMs folder, or the build products>`.
  - **Backend** (`visor-server`): not uploaded. The server bundle is minified by Vite, which mangles names in the application's own code, and then bundled again by Bun, which doesn't read the first step's source map, so a map from the second step points at minified code. Readable frames need the two maps composed, or the first step left unminified.
- To report from a new place on the server, call `logger.error` or `logger.fatal` and put the `Error` in a property, like `{ error }`. The log sink sends the record's template and that `Error` only, never the message with its values filled in. Keep the `Error` out of the template if its message can hold content. Pi Durable's `onReport` and the API's error handler do this. In the web app, add a capture point in `web/error-reports/apply.ts`.
- The iPhone app starts Sentry from the same answer. See [the iOS notes](ios-app.md#error-reports).

### Processes and safety

- `Bun.spawn` and `Bun.which` default to Visor's startup environment and miss what the owner's shell loads later. Run commands through [`processes/capture.ts`](../../apps/app/src/server/processes/capture.ts) or pass `env: process.env`, and resolve executables with `Bun.which(name, { PATH: searchPath() })`.
- [Pass fixture executable paths in tests](testing.md#how) instead of relying on PATH.
- Keep execution code and credentials server-only. Log with LogTape (`getLogger(['visor', 'feature'])`) and never log tokens, request bodies or file contents. CLI output for a person may use `console`.
- Only the owner's chat starter (`app.chats.createChat`, behind `POST /api/chats`) may start a chat outside the owner's projects, through `ownerFolder` and `apps/app/src/server/folders/owner-folders.ts`: real paths only, never home, its ancestors, Visor's profile, system folders, `~/Library` or hidden folders in home. Agent tools, crons, Discord and linked instances stay in projects and their worktrees.
- Authenticate before binding beyond loopback. Serve and search only FFF-indexed files, so Git-ignored files stay private. See [sandbox behavior](https://visor.chadlefort.com/docs/using/agent-tools/#sandbox).

## CLI boundaries

- The app and other packages never import the CLI or `@visor/cli-shared`. The CLI may import only `packages/shared`, `packages/brand` and `packages/cli-shared`. See [shared implementation](cli.md#shared-implementation).
- `packages/shared/src/managed-protocol.ts` owns the managed schemas; see [the protocol](managed-protocol.md).
- Visor runs the binary in its checkout, the one bundled in `Resources/app/bin`, or the one `VISOR_CLI_PATH` names, never a PATH lookup or terminal link. Rebuild after changing the CLI. Install and build steps live in [CLI internals](cli.md#build-and-install).

## Marketing site

[`apps/site/README.md`](../../apps/site/README.md) covers development. It's one Astro static site with Starlight docs at `/docs`.

- `bun run site:dev` serves the site and docs on port 3180, and `check` runs `bun run site:typecheck`. The production `build` and `typecheck` leave the site out, because deploy machines don't serve it and Astro's compiler needs AVX.
- `tooling/package-boundaries.ts` keeps the site to `@visor/design-system`, `@visor/ui`, `@visor/brand`, `@visor/shared` and its own packages.
- Commit web encodes under `apps/site/src/media`; masters stay out of Git.
- It deploys by hand to Cloudflare (`apps/site/wrangler.jsonc`) with `bun run site:deploy` or the manual Site workflow.

## Chrome extension

[`apps/browser-extension/README.md`](../../apps/browser-extension/README.md) covers development and the [user guide](https://visor.chadlefort.com/docs/using/browser-extension/) covers use. `bun run extension:build` fails on React Compiler diagnostics, and root `typecheck`, `check` and `build` include its strict Chrome-typed project. Pairing uses a one-time code from **Settings → Browser extension** and a revocable capability bound to the extension's exact origin; owner sessions and Origin checks stay unchanged elsewhere.

## How the editor reaches the app

The editor never imports the app. `EditorHost` (`packages/editor/src/host.tsx`) takes the agent action and the app's comment, diff, Markdown and Code view components, supplied once by `apps/app/src/web/code/editor-host.ts` as lazy chunks. `PreferencesProvider.tsx` supplies preferences, and the app owns their storage keys. Agent glue, comment delivery and leader keys stay in the app because they read the dashboard or post messages. The editor's backend stays in `apps/app/src/server/code`.

Possible later splits (connectors, demo, local backend, desktop, GitHub and Jira panels, settings, workflow) are candidates only. Don't move code toward them during unrelated work, and recheck the dependency graph first.
