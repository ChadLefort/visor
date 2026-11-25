# Visor

Visor is a local development agent, a TanStack Start app on Bun built on Pi Durable.

## Read when relevant

- [Product contract](docs/internal/north-star.md) and [feature behavior](apps/site/src/content/docs/docs/), the published user docs
- [Workspace and server conventions](docs/internal/monorepo.md), package READMEs and the [contributor docs](docs/internal/README.md)
- [Forms, persisted state, and keyboard and Vim navigation](docs/internal/ui.md)
- [UI design](DESIGN.md) and [the design system](packages/design-system/README.md)
- [Testing](docs/internal/testing.md)

## Architecture

- Organize by feature. Server code lives in `apps/app/src/server` and web UI in `apps/app/src/web`. Repo-wide tooling goes in `tooling/`; app-specific build tooling stays in that app. `bun run check` enforces package import boundaries.
- Pi Durable owns conversation persistence, recovery, scheduling and cancellation. Do not build parallel systems around it.
- One backend owns the SQLite database. Use the owned store and Drizzle for app data, and Pi Durable's APIs for its data. Generate and embed migrations; never rewrite shipped migrations or use schema push.
- TanStack Query owns server state, Router search params hold linkable state, and Zustand holds client state. Persist through the existing layer, not browser storage directly.
- Visor runs CLIs built from this checkout, bundled with the app, or named by `VISOR_CLI_PATH`, never one found on `PATH`.

## Code

- Follow nearby code and the `personal-code-style` skill. Prefer direct solutions and established packages over custom machinery.
- Keep tests beside their source. No barrel files, compatibility forwarding modules or dead replacement code.
- Use Bun with the repo's scripts and lockfile. Use Bun APIs on the server and web-standard APIs in browser code. Do not upgrade global Bun.
- Use React Aria for web interactions, TanStack Form for forms, OpenTUI for terminal UI, and the tokens in `DESIGN.md`.
- Validate wire data with shared Zod schemas through the existing Hono middleware and typed clients.
- Use semantic structure and shared layout components for new pages and sections so Vim navigation finds their panes (see `docs/internal/ui.md`).

## Keep it untangled

Build so no cleanup pass is needed later. For each piece, ask whether it changes together with what it depends on.

- **One owner per rule or value.** Server, web and iOS never keep separate copies. Either the server sends the answer, or `packages/shared` owns it and `tooling/ios-contract.ts` carries it to Swift. Shared client rules keep a fixture file listed in `packages/shared/shared-fixtures.json` that both suites read.
- **No hidden links.** Modules never read globals, saved defaults or files set by another module, and callers never rely on call order. Keep a feature's pieces together.
- **No needless links.** Callers do not reach into internals, and stable code does not import volatile code. General functions take no parameter only one caller understands.
- **No surplus.** No pass-through wrappers, no options for things that never vary, and delete what you replace.
- **Few special cases.** A one-value `if`, swallowed error, fixed sleep/retry or skipped test usually signals a missing abstraction.
- **Useful comments.** Explain what code cannot show (platform quirks, library behavior), never restate the code.
- **Honest tests.** Tests fail on real regressions and only then. Do not test internals or mirror implementation logic.
- **Clean branch.** `bun run check` runs Fallow on changed files and fails on dead code, duplication or complexity. Fix what it reports.

## Safety

- Preserve the workflow and isolation rules in the product docs. They govern agents running inside Visor, not work on this repo.
- Keep credentials and server execution code out of client bundles. Never log secrets or file contents; use LogTape for server logs.
- Require authentication beyond loopback. Preserve sandbox boundaries and Git-ignored file protections.
- Use fixtures in tests and dev, never paid models, live Jira, GitHub publication or workplace services.

## Validation

- `bun run check` runs types, formatting, lint, health, dead code, a Fallow diff audit, React Compiler, size budgets and doc command checks. The commit hook runs it too. Fix issues instead of suppressing them. Split functions when parts do separate jobs, not just to satisfy line limits.
- Run `bun run test:affected` and `bun run test:browser:affected`. Run the full suite only when asked or preparing a release.
- Prove performance changes with `bun run bench --compare`, and build changes with `bun run build`. See [testing guidance](docs/internal/testing.md).
- Review the final diff and report checks and blockers. Do not commit unless asked.
