# Monorepo

Visor is a Bun workspace with one lockfile and root-level checks. `apps/` holds what's built and shipped on its own, and `packages/` holds libraries other workspaces import. Apps import packages, never other apps (only tests and fixtures may load another app as it ships), and packages never import apps.

- `apps/app` is the `@visor/app` dashboard: `src/`, `desktop/`, `e2e/`, Storybook, the bench's `perf/`, and the Vite, Electrobun and Drizzle configs. Its scripts run from its folder, and the root scripts delegate to them.
- `packages/*` contains TypeScript source libraries. Their `exports` point to individual `.ts`, `.tsx` and `.css` files, with no package build step.
- `apps/cli` is Visor's managed CLI, with its build tooling in `apps/cli/tooling`. Its shared implementation is the `packages/cli-shared` package.
- `apps/browser-extension/` is the private `@visor/browser-extension` Bun workspace package for the unpacked Chrome MV3 page-capture extension. It owns its dependencies and scripts and imports shared wire schemas and small UI controls, not app or CLI modules.
- `apps/frame/` is the private `@visor/frame` workspace for the wall photo frame: the page Visor serves at `/frame/` (`src/`, a Vite build that targets the frame's Chrome 106 WebView and keeps to its first-load budgets, checked by `build/bundle.test.ts`) and the native Android app that shows the same screens from the same stream (`android/`, Kotlin, built with Gradle). Its `build/` holds the page's build tooling and the Kotlin test runner, and `android/tools/generate.ts` writes Kotlin from `@visor/shared` and the design system. It imports packages only; the app serves its built page, resolved in `apps/app/src/server/frame/page-root.ts`, and the desktop stage builds it into the app's resources. See [its README](../../apps/frame/README.md).
- `apps/home-assistant/` is the private `@visor/home-assistant` workspace for what installs into Home Assistant rather than running in Visor: the `visor` custom integration (`custom_components/visor`, Python, Home Assistant's voice conversation agent) and Visor's ESPHome firmware for the Voice PE (`esphome/`). Its `tooling/` holds the integration's check, which root `check` runs, and the copy script. It imports nothing from other workspaces.
- `apps/site/` is the private `@visor/site` Bun workspace package for Visor's Astro marketing site. It owns its dependencies and scripts and imports only `@visor/ui`, `@visor/brand` and `@visor/shared` (and `@visor/testing` in its tests), never app, editor or CLI modules.

The root keeps the workspace's own files: the lockfile, `bunfig.toml` (install, test, format and lint settings), Fallow and React Doctor config, the Playwright config (its browser tests sit beside their source in every workspace), the docs, and `tooling/`, the repository-wide checks: lint, statement spacing, test lanes and timings, package boundaries, the Git hook and coverage. Build tooling for one app stays in that app, like `apps/app/src/build` and `apps/cli/tooling`. Bun reads `bunfig.toml` only from the working directory, so tests run from the root, and `apps/app/bunfig.toml` repeats `env = false` for the app's scripts.

Everything shares `tsconfig.base.json`. The root `tsconfig.json` supplies browser JSX and libraries for the packages and tooling, and the app's `apps/app/tsconfig.json` extends it with the `@/` alias for `apps/app/src`; `tsconfig.cli.json` supplies OpenTUI JSX and CLI checks. Bun builds the binary. TypeScript checks types without emitting JavaScript or declarations.

## Package map

Each package has a README: [`@visor/editor`](../../packages/editor/README.md), [`@visor/ui`](../../packages/ui/README.md), [`@visor/brand`](../../packages/brand/README.md), [`@visor/testing`](../../packages/testing/README.md), [`@visor/shared`](../../packages/shared/README.md) and [`@visor/design-system`](../../packages/design-system/README.md), whose README is the brand book itself.

Dependencies point one way: app -> editor -> ui -> brand -> shared. Any app or package may read `@visor/design-system`, which is data, not code. `@visor/testing`, the test harness, is for tests only: it sits above ui, and any test may import it, UI's own included, but nothing that ships may. `tooling/package-boundaries.test.ts` fails on anything else, including an import from a package back into `apps/app/src/`, or an npm package a package's manifest doesn't declare.

| Package                | Holds                                                                                                                                                                                                 | May import                        |
| ---------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------- |
| `@visor/shared`        | Types, validation and rules used by both server and client. No React.                                                                                                                                 | npm only                          |
| `@visor/brand`         | Sentinel's pixels, sizes and intro, the brand palette and wordmark, its SVG and PNG renderers, and the templates for every committed icon, banner and logo. No React.                                 | shared                            |
| `@visor/ui`            | Controls, bottom sheet, context menu, command registry, keymap, Vim (modes, picker keys, motions, preference), syntax theme state, shared styles and fonts, the API helpers                           | shared, brand                     |
| `@visor/testing`       | The test harness: component rendering, the browser test fixture, its fixture server and builds, touch gestures, memory storage, the Chrome to run. Tests and test tooling only                        | shared, brand, ui                 |
| `@visor/editor`        | The in-app editor: CodeMirror setup, Vim bindings, language server client, comments in the file, tabs, pickers, file tree, open in an installed editor, and the code view (Pierre, Shiki, `diff.css`) | shared, brand, ui                 |
| `@visor/design-system` | The design system: tokens, the brand book, component guidelines and logos, synced to Claude's Design System artifact. Its `tooling/` generates `tokens.json` from ui and shared                       | nothing (its tooling: shared, ui) |
| `@visor/app`           | Everything else: routes, server, desktop app, demo, workspace views, integrations, conversation                                                                                                       | all of the above, and itself      |

`exports` lists only what something outside the package imports, so a package's surface is what's really used. The editor's tests and fixtures in the app reach the rest through its one `testing/*` entry, which `package-boundaries.ts` keeps to test and fixture files. Inside a package, imports are relative. Tests sit beside their source and `bun test` finds them from the root, where `bunfig.toml`'s preload applies.

`@visor/brand` is the one home for Visor's brand. `bun run brand:build` writes every committed brand file, from the README banner and tour thumbnail to the favicon, the DMG background, the Home Assistant icons and `@visor/design-system`'s logos and cover, and `bun run brand:check`, part of `bun run check`, fails when one drifts. The React `SentinelMark` stays in `@visor/ui`, since it draws in the theme's tokens. See [its README](../../packages/brand/README.md).

The server still owns the editor's backend (`apps/app/src/server/code`, the language server sessions included); only the UI moved.

Organize code by feature and split folders that contain separate features. Drop redundant folder prefixes from filenames, and avoid catch-all `utils` or `helpers` folders. Build and quality tooling belongs in `tooling/`, the app's `apps/app/src/build` or a package's own `tooling/`, like `packages/brand/tooling` and `packages/design-system/tooling`, not product features. Prefer maintained community packages for generic problems, pin exact versions for new dependencies, and check client-bundle size.

## Server conventions

### HTTP and wire data

[`apps/app/src/server/api.ts`](../../apps/app/src/server/api.ts) is the composition root: it mounts one Hono app behind TanStack Start's `/api/$` route and imports every feature's routes. Preserve the outer handler's admission limit, aborts and shutdown drain. [`apps/app/src/lib/http`](../../apps/app/src/lib/http) is the toolkit features import (middleware, responses, body readers and the event-stream pump) and imports no feature code beyond types.

Shared middleware runs in order: request logging, security headers, Host checks, keyed server routes, Origin checks, sign-in/sign-out, then the owner's session. Keep this ordering and the central error handler rather than repeating those checks in features. [`request-policy.ts`](../../apps/app/src/server/auth/request-policy.ts) is the one Host/Origin/Sec-Fetch-Site policy, for the API, LAN sharing and the launch route, and [`keyed-routes.ts`](../../apps/app/src/server/keyed-routes.ts) both mounts the routes servers reach with a key and exports their path list.

- Each feature's `route.ts` owns its full paths, and everything mounts at `/api`, so a web client is always `hc<FeatureApp>('/api')`. A feature mounts only its own routes; the composition root passes it the narrow services it uses rather than `Application`. Export the routes' type for the client.
- Validate HTTP, linked-instance and URL data with `zod/mini` schemas beside their types in `packages/shared`; derive types with `z.infer`, not hand-written guards.
- Use [the shared middleware](../../apps/app/src/lib/http/middleware.server.ts). `jsonBody` and `parsedBody` bound body reads; `queryOf` and `paramOf` validate query and path data; `requestContext(c)` gives a request's abort-aware context. Read through `c.req.valid` and set a body byte limit.
- Read a body from another process (a peer instance, Chrome, an image host) with [`readBounded` or `readBoundedJson`](../../packages/shared/src/bounded-body.ts), never `response.json()`, so a limit and deadline apply.
- A long-lived stream uses [`ownStream` or `ownedEventStream`](../../apps/app/src/lib/http/response.server.ts), which end it with the session, the request or sign-out and send the heartbeat.
- Call `stillSignedIn` after slow work so a sign-out during the request wins.
- Use literal route paths and plain `:params`. Regex parameters break typed `hc` access and Hono's slash-spanning matching. Return `c.json` so response types reach the client.
- The browser calls its own backend with a feature's `hc<FeatureApp>` and `call`. Responses from other instances still need schema validation through `request` or `post`.

### Data and agent runtime

Only [`owned-store.ts`](../../apps/app/src/server/database/owned-store.ts) opens the app's private SQLite file and holds its lock. Use Drizzle's query builder for app tables; raw SQL is limited to migrations, connection setup and backups. Reach Pi Durable's tables only through its APIs. Follow the [migration workflow](testing.md#database-migrations) for schema changes.

Pi Durable runs every conversation. Register tools and prompt sections through `apps/app/src/server/runtime/application.ts`; seldom-used tools are deferred and discovered with `tool_search`, with a prompt section explaining their availability.

### Processes and safety

`Bun.spawn` and `Bun.which` default to Visor's startup environment, missing changes loaded later from the owner's shell.

- Run commands through [`processes/capture.ts`](../../apps/app/src/server/processes/capture.ts), or pass `env: process.env`.
- Resolve executables with `Bun.which(name, { PATH: searchPath() })`.
- [Pass fixture executable paths in tests](testing.md#how), rather than relying on PATH.

Keep execution modules and credentials server-only. Server logs use LogTape categories such as `getLogger(['visor', 'feature'])`. Never log tokens, request bodies or file contents. CLI output for a person may use `console`.

Only the owner's own chat starter (`app.chats.createChat`, behind `POST /api/chats`) may start a chat in a folder outside the owner's projects, through `ownerFolder` and the rules in `apps/app/src/server/folders/owner-folders.ts`: real paths only, never home, its ancestors, Visor's profile, system folders, `~/Library` or hidden folders in home. Agent tools, crons, Discord and linked instances use starters without it, so they stay in projects and their worktrees.

Authenticate before binding beyond loopback. Serve and search only FFF-indexed code files so Git-ignored files stay private. See [sandbox behavior](https://visor.chadlefort.com/docs/using/agent-tools/#sandbox) for command and file restrictions.

## Managed CLI

- `apps/cli` builds `apps/cli/dist/visor`, Visor's one CLI. See [its capabilities](cli.md#capabilities).
- `packages/cli-shared` provides `@visor/cli-shared` and the terminal UI, command and managed-workspace implementation the CLI uses, and that a visor of your own builds on.
- `apps/cli/tooling` holds the Bun build, React Compiler preflight, TypeScript wrapper and optional terminal-link installer.
- `packages/shared/src/managed-protocol.ts` owns the Zod Mini request and result schemas. The app and visor import these directly; types come from `z.infer`. See [the protocol](managed-protocol.md).

The app and the other packages never import the CLI or `@visor/cli-shared`. The CLI may import only `packages/shared`, `packages/brand` and `packages/cli-shared`. The package-boundary test checks relative paths and package imports. A visor built outside this repository follows the same rule; what it imports is kept public by `.fallowrc.jsonc` and `tooling/outside-visor-surface.test.ts` (see [CLI internals](cli.md#shared-implementation)). The source import retained the original repository's history through a subtree merge, followed by file moves; `git log --follow packages/cli-shared/src/managed/provider.ts` follows the original commits.

### Build and check

Run `bun install`, then `bun run cli:build`. The production `build` script also builds it. `bun run cli:compiler` checks for compiler warnings and runs before each build.

Root type, lint, format, spacing, health and staged checks include the CLI. It has one TypeScript project for its source, tests and `bin/` entrypoint; package scripts call the root runner. Lint uses browser rules for the app and OpenTUI/React 19 rules for the CLI.

`bun run test` includes CLI tests. For only those tests, run `bun test apps/cli/ packages/cli-shared/ --parallel=4` from the root so the credential-isolating preload applies.

### Binary ownership and terminal links

Visor uses the binary in its own checkout, or the one `VISOR_CLI_PATH` names, independently of PATH and terminal links. Desktop releases and checkout installs compile it into `Resources/app/bin`, without touching the checkout's. The app asks that binary what it offers rather than which visor it is. There is no external source checkout or CLI version pin. Rebuild after changing the CLI.

For your terminal only, run `bun run cli:install` after building. It links `visor` into `~/.local/bin`, without changing shell startup files or replacing another installation. `bun run cli:uninstall` removes only this checkout's link. `BIN_DIR` selects another directory.

Source this checkout's `apps/cli/bin/visor-wrapper.sh`. Keep the linked checkout in place. See [CLI installation and shared state](../../packages/cli-shared/README.md).

## Marketing site

[`apps/site/README.md`](../../apps/site/README.md) covers development. It is one Astro static site with the Starlight docs as an integration, served at `/docs`: `bun run site:dev` serves both on port 3180 from one dev server, and `bun run site:build` delegates to `bun run --cwd apps/site build`, whose `bun --bun astro build` writes the ignored `apps/site/dist/`, docs and search index included. Static sections are Astro components; the animated scenes are React islands compiled with the React Compiler through `oxc-transform-react`, as in the app. `bun run site:typecheck` runs `tsc` 7.1 with `@astrojs/ts-content-mapper` over the site, docs included, so `.astro` files are type-checked too; root `check` includes `site:typecheck` and root tests discover its adjacent tests, but the production `build` and `typecheck` leave the site out: deploy machines don't serve it, and Astro's native compiler needs a CPU with AVX, which some older servers lack. `tooling/package-boundaries.ts` keeps the site's `.ts`, `.tsx` and `.astro` files to `@visor/design-system`, `@visor/ui`, `@visor/brand`, `@visor/shared` and its declared packages. Its media are web encodes committed under `apps/site/src/media`; masters stay out of git. It deploys by hand to Cloudflare as the `visor-site` Worker serving `apps/site/dist` at visor.chadlefort.com (`apps/site/wrangler.jsonc`), with `bun run site:deploy` or the manual Site workflow (`.github/workflows/site.yml`); `apps/site/public/_headers` sets its caching.

## Chrome developer extension

The [Chrome extension guide](https://visor.chadlefort.com/docs/using/browser-extension/) covers installation, pairing and use. [`apps/browser-extension/README.md`](../../apps/browser-extension/README.md) covers development and isolated validation. Its package manifest declares the runtime dependencies and development types, including extension-only `@types/chrome`; installation uses the root Bun lockfile. `bun run extension:build` delegates to `bun run --cwd apps/browser-extension build`, whose `bun build.ts` uses Bun's browser target with React Compiler enabled to build `src/worker.ts` and the `popup.html` entrypoint, which imports `src/popup.tsx`. It copies the manifest into the ignored `apps/browser-extension/dist/` unpacked-load folder alongside stable `worker.js`, compiled `popup.html`, and the popup's hashed JavaScript, CSS and local assets. Compiler diagnostics fail the build.

`bun run extension:typecheck` delegates to `bun run --cwd apps/browser-extension typecheck`, whose `bun --check --tsconfig-override tsconfig.json` uses the extension's separate strict TypeScript project, including Chrome API types. Root `typecheck`, `check` and the production `build` include this check; the production build also builds the extension. Root tests discover its adjacent tests. The package's `test` script runs `cd ../.. && bun test apps/browser-extension/` to preserve the root credential-isolating preload. Fallow registers the worker, popup and build entrypoints explicitly.

The extension connects to the backend through a one-time code created in **Settings → Browser extension**, not through a Chrome Visor tab. Dedicated routes use a limited, revocable capability bound to the extension origin; normal owner-session and Origin checks remain unchanged elsewhere. Linked-instance discovery and delivery use the existing server-to-server link trust. An authenticated desktop receiver adds accepted captures to the existing draft store and acknowledges delivery; it never sends a message. Shared Zod schemas define this protocol. Chrome's optional host permission is scheme-and-host scoped, while the worker enforces the exact paired backend origin, including its port. Pairing records use the existing private secrets store, not a second database or synced credentials.

## How the editor reaches the app

The editor never imports the app, so the app hands it what it needs:

- `apps/app/src/web/preferences/PreferencesProvider.tsx` supplies Vim and pet choices through the UI context and pane widths through the editor layout context. The app owns persisted preferences and dashboard layout, including their existing storage keys. App shell styles live in `apps/app/src/web/assets/styles/styles.css`.
- `packages/editor/src/host.tsx` defines `EditorHost`. It accepts the agent action and the app's comment, diff, Markdown and Code-view components.
- `apps/app/src/web/code/editor-host.ts` supplies a stable value once through `apps/app/src/web/dashboard/App.tsx`. Its comment, Markdown and diff components are lazy chunks that load with the Code view, so the host doesn't add those costs to unrelated pages.
- `CodeBrowser` takes the address and folder as props from `apps/app/src/web/code/CodeRoute.tsx`, and `CodeFinder` takes its open finder from `apps/app/src/web/code/HostedCodeFinder.tsx`, which is where the router and dashboard stay.

## Left in the app, and why

- `apps/app/src/web/code/ask-agent.ts`, `hooks.ts`, `ConversationPicker.tsx` and `SnippetChips.tsx`: agent glue. They read the dashboard and post messages, or belong to the composer.
- `packages/editor/src` keeps editor browser and unit tests beside the source, using a neutral host and local preference context. Its test harnesses also serve the app's integration suites.
- `apps/app/src/web/code` keeps tests of app leader keys, comment delivery, the terminal, navigation and real language server routes.
- `apps/app/src/web/shared/review/Comment.tsx` and `apps/app/src/web/shared/markdown/Markdown.tsx`: Markdown links into conversations, and comments use the shared Markdown editor, so the host injects them. Comment data lives in `packages/shared/src/code/comments.ts`.
- `apps/app/src/web/vim/LeaderKeys.tsx`, `KeyGuide`, `useLeaderKeys`: app dispatch and guides stay above the editor. Each feature offers its own leader through command registration. `useVimNavigation` keeps its row, control and tab movers (`pane-rows.ts`, `controls.ts`, `tabs.ts`) beside it.
- `apps/app/src/web/keys/hooks.ts`: the keymap's saved bindings come from the dashboard.

## Future package boundaries

These are candidates, not instructions to move code during unrelated work. Recheck the dependency graph before attempting a split:

1. Connectors. Discord, Home Assistant and Google are relatively isolated. A shared runtime interface could keep them optional, but their chat and tool dependencies need a home first.
2. Demo. A separate package could isolate fixtures, but needs server exports rather than a package depending back on the app.
3. Local backend. A useful process boundary for desktop and CLI callers; auth must move with it or below it.
4. Desktop. Split after the local backend. Packaging and release paths need real-install validation.
5. GitHub and Jira panels. Extract shared diff and Markdown UI first; Jira also depends on workflow behavior.
6. Settings. Leave in the app unless feature-owned sections justify a split; settings naturally touch many features.
7. Workflow. Untangle cycles before moving it. A standalone guard is a smaller candidate than the whole engine.
