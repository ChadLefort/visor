# Visor

Visor is an app for working with coding agents side by side, built on Pi Durable and Bun. The repo covers the web/desktop app (`apps/app`), CLI/TUI (`apps/cli`), native iPhone app (`apps/ios`), native Mac app (`apps/macos`), what both are built from (`packages/apple`), wall frame web and Android apps (`apps/frame`), Chrome extension (`apps/browser-extension`), Home Assistant integration (`apps/home-assistant`), APNs push relay (`apps/push-relay`), and docs site (`apps/site`).

## Read when relevant

- [Product contract](docs/internal/north-star.md) and [feature behavior](apps/site/src/content/docs/docs/), the published user docs
- [Workspace and server conventions](docs/internal/monorepo.md), package READMEs and the [contributor docs](docs/internal/README.md)
- [Forms, persisted state, and keyboard and Vim navigation](docs/internal/ui.md)
- [UI design](DESIGN.md), [sizes and layout across the apps](docs/internal/look.md) and [the design system](packages/design-system/README.md)
- [iOS app](docs/internal/ios-app.md)
- [Wall frame web](apps/frame/README.md) and [Android frame](apps/frame/android/README.md)
- [CLI internals](docs/internal/cli.md), [MCP server](docs/internal/mcp.md) and [Chrome extension](docs/internal/browser-extension.md)
- [Testing](docs/internal/testing.md)

## Architecture

- Organize by feature at every level, not just `apps/app/src/server`, `web` and `desktop`. Inside a package, app or Swift module, a feature's code, tests and fixtures live in a directory named for the feature, never in a shared root and never in kind directories (`utils/`, `types/`, `constants/`). A new file joins its feature's directory, or starts one. "Follow nearby code" never means adding to a flat pile. `bun run lint` enforces this through `tooling/lint/feature-directories.ts`. Repo-wide tooling, and tooling that crosses workspaces like `tooling/ios` and `tooling/frame-icons.ts`, goes in `tooling/`; build tooling for one app stays in that app. Package import boundaries (`packages/*`) are enforced by `tooling/lint/package-boundaries.test.ts` during `bun run test` / `bun run test:affected`.
- Pi Durable owns conversation persistence, recovery, scheduling and cancellation. Do not build parallel systems around it.
- One backend owns the SQLite database. Use the owned store and Drizzle for app data, and Pi Durable's APIs for its data. Generate and embed migrations; never rewrite shipped migrations or use schema push.
- In `apps/app/src/web`, TanStack Query owns server state, Router search params hold linkable state, and Zustand holds client state. Persist through `persistedStore`, not browser storage directly. Other apps use their own platform storage (`apps/frame` `localStorage`, extension `chrome.storage`, iOS Keychain/UserDefaults, Android SharedPreferences).
- Visor runs CLIs built from this checkout, bundled with the app, or named by `VISOR_CLI_PATH`, never one found on `PATH`.

## Code

- Follow nearby code. Prefer direct solutions and established packages over custom machinery.
- Keep TypeScript unit and component tests beside their source (E2E lives in `apps/app/e2e/`, Swift tests in `apps/ios/` targets and `packages/apple` packages, Android tests in `apps/frame/android/src/`). No barrel files, compatibility forwarding modules or dead replacement code.
- Use Bun with the repo's scripts and lockfile. Use Bun APIs on the server and web-standard APIs in browser code. Do not upgrade global Bun.
- Match each platform's UI stack: React Aria, TanStack Form and `DESIGN.md` tokens in `apps/app/src/web`; OpenTUI in `apps/cli`; SwiftUI, Observation and Swift 6 (Liquid Glass on controls only) in `apps/ios`, `apps/macos` and `packages/apple`; Chrome 106-safe CSS without React Aria/`@visor/ui` in `apps/frame` web and Kotlin Views/Canvas in `apps/frame/android`; Astro/Starlight in `apps/site`.
- Validate wire data with shared Zod schemas through the existing Hono middleware and typed clients.
- Use semantic structure and shared layout components in `apps/app/src/web` so Vim navigation finds panes (see `docs/internal/ui.md`).

## Keep it untangled

Build so no cleanup pass is needed later. For each piece, ask whether it changes together with what it depends on.

- **Reuse before you build.** Look for an existing component, helper or service API first: `packages/ui` for the web, `packages/apple` for iPhone and Mac, `packages/cli-shared` for the terminal, `packages/shared` for everything else. When none exists and a second place needs it, move it into the right package and use it from both, in the same change. Test setup counts too.
- **One owner per rule or value.** Server, web, iOS and Android Frame never keep separate copies. Either the server sends the answer, or `packages/shared` owns it and `tooling/ios/ios-contract.ts` (iOS) or `apps/frame/android/tools/generate.ts` (Android) carries it across platforms. Shared client rules keep a fixture listed in `packages/shared/shared-fixtures.json` that each suite reads. Before writing a limit, path, enum list, timeout or rule in a client, search `packages/shared` and the server for it and use that owner.
- **No hidden links.** Modules never read globals, saved defaults or files set by another module, and callers never rely on call order. Keep a feature's pieces together.
- **No needless links.** Callers do not reach into internals, and stable code does not import volatile code. General functions take no parameter only one caller understands.
- **No surplus.** No pass-through wrappers, no options for things that never vary, and delete what you replace.
- **Only forward.** Visor does not support older versions of itself. Write no fallbacks, backfills, aliases, shims or version checks for an older app, server, linked instance or saved setting. People who don't update stay on the version they have. A database change still ships its migration, so updating keeps everyone's data, and a migration may repair data that a release damaged.
- **Few special cases.** A one-value `if`, swallowed error, fixed sleep/retry or skipped test usually signals a missing abstraction.
- **Useful comments.** Explain what code cannot show (platform quirks, library behavior), never restate the code. The reason on the lint marker is the comment, in one line. Add a second one under it only when a protocol or an ordering rule doesn't fit there.
- **Honest tests.** Tests fail on real regressions and only then. Do not test internals or mirror implementation logic.
- **Clean branch.** `bun run check` runs Fallow on changed files and fails on dead code, duplication or complexity. Fix what it reports.
- **Cleanup before `main`.** When a feature works, have a fresh agent that didn't write it review the whole diff for copies of things Visor already has, tests that prove the same thing twice, and handling for cases that can't happen. Fix what it finds before the feature reaches `main`.

## Safety

- Preserve the workflow and isolation rules in the product docs. They govern agents running inside Visor, not work on this repo.
- Keep credentials and server execution code out of client bundles. Never log secrets or file contents; use LogTape for server logs.
- Require authentication beyond loopback. Preserve sandbox boundaries and Git-ignored file protections.
- Use fixtures in tests and dev, never paid models, live Jira, GitHub publication or workplace services.

## Validation

- `bun run check` runs types (including `site:typecheck` and `home-assistant:check`), formatting (including Swift), generated-file checks (`check:generated`), lint (including SwiftLint), health/dead code, Fallow diff audit, React Compiler, size budgets and doc command checks. The commit hook runs it too. It does not run package-boundary tests or build/test Android Kotlin. Fix issues instead of suppressing them; split functions when parts do separate jobs, not just to satisfy line limits.
- Only run tests for the direct fix, by file name, and never the full suite: `bun test <file>`, `bun run test:browser <file>` or `bun run e2e <file>`. CI runs the rest after a push.
- Run the wide suites only for a release or when asked: `bun run test`, `bun run test:affected` (triggers Kotlin and Swift lanes automatically when their paths or shared fixtures change), `bun run test:browser:affected`, `bun run test:swift`, `bun run ios:snapshots`, `bun run ios:ui`, `bun run frame:test:kotlin`.
- Prove performance changes with `bun run bench --compare`, and build changes with `bun run build` (plus `bun run site:build`, `bun run test:swift` or `bun run --cwd apps/frame build:apk` when touching those targets). See [testing guidance](docs/internal/testing.md).
- Review the final diff and report checks and blockers. Do not commit unless asked.
