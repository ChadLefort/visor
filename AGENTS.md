# Visor

Chad's local development dashboard. One TanStack Start app on Bun, with React, TypeScript, Tailwind and Pi Durable. The desktop app is a window onto the backend daemon. The managed `visor` CLI lives in the same workspace.

## Read when relevant

- [Product contract](docs/internal/north-star.md) and [feature behavior](apps/site/src/content/docs/docs/), the published user docs
- [Workspace and server conventions](docs/internal/monorepo.md), package READMEs and the [contributor docs](docs/internal/README.md)
- [Forms, persisted state and keyboard navigation](docs/internal/ui.md)
- [Keyboard and Vim navigation](docs/internal/ui.md#keyboard-navigation)
- [UI design](DESIGN.md) and [the design system](packages/design-system/README.md)
- [Testing](docs/internal/testing.md)

## Architecture

- Organize by feature. `apps/` holds what's built and shipped on its own (the app, CLI, site, docs and extension) and `packages/` the libraries they import. Apps never import other apps, and packages never import apps. Server code lives in `apps/app/src/server` and web UI in `apps/app/src/web`. Keep build tooling separate from product code: repository-wide checks in `tooling/`, an app's own build tooling in that app.
- Package dependencies flow app -> editor -> UI -> shared, never back into the app. Every app and package may read the design system, `@visor/design-system`. App code must not import CLI code; CLIs may use only `packages/shared` from the app side.
- Pi Durable owns conversation persistence, recovery, scheduling and cancellation. Don't build parallel systems around it.
- One backend owns the SQLite database. Use the existing owned store and Drizzle for app data, and Pi Durable's APIs for its data. Generate and embed migrations; never rewrite shipped migrations or use schema push.
- TanStack Query owns server state, Router search params hold linkable state, and Zustand holds client state. Use the existing persistence layer rather than direct browser storage.
- Visor runs CLIs built from this checkout or bundled with the app, or the one the owner names with `VISOR_CLI_PATH`; never one found on PATH.

## Code

- Follow nearby code and the `personal-code-style` skill. Prefer direct solutions and established packages over generic machinery.
- Keep tests beside their source. No barrel files, compatibility forwarding modules or abandoned replacement code.
- Use Bun and the repository's scripts and lockfile. Prefer Bun APIs on the server and web-standard APIs in browser code. Don't upgrade global Bun.
- Use React Aria for web interactions, TanStack Form for forms, and OpenTUI for terminal UI. Follow `DESIGN.md` and use design tokens.
- Validate wire data with shared Zod schemas. Use the existing Hono middleware and typed clients rather than duplicating validation or request handling.
- Reuse the shared keymap and existing Vim navigation conventions. New pages and sections use semantic structure and the shared layout components so the Vim pane engine finds their panes; add `data-vim-*` overrides only for unusual layouts (see keyboard navigation).
- Keep the React Compiler enabled. Fix diagnostics rather than suppressing them.

## Safety

- Preserve the workflow and isolation rules in the product docs. These describe agents running inside Visor, not blanket restrictions on maintaining this repository.
- Keep credentials and server execution code out of client bundles. Never log secrets or file contents; server logs use LogTape.
- Require authentication beyond loopback. Preserve sandbox boundaries and Git-ignored file protections.
- Tests and development use fixtures, not paid models, live Jira, GitHub publication or workplace services.

## Validation

- Run checks relevant to the change. `bun run check` covers types, formatting, spacing, generated files, lint, fallow's health score and dead code, the React Compiler, the page size budgets and the commands the docs name, for the app and the CLI. The commit and merge hooks run all of it. See [testing guidance](docs/internal/testing.md) for focused checks, the gates and CI concurrency.
- Validate a change with `bun run test:affected` and `bun run test:browser:affected`, which run only the bun tests and the browser tests the change reaches. Don't run the whole suite, `bun run test` or a bare `bun run test:browser`, unless the owner asks or a release is being prepared.
- Run `bun run format:spacing` before `bun run format`.
- Lint fails functions over 80 lines of code (blank lines and comments don't count), and `bun run health` fails functions past the complexity limits or a score under 92. Don't split a function just to make it shorter; split it when its parts do separate jobs.
- Performance changes are proven with `bun run bench --compare`; see [performance](docs/internal/testing.md#performance).
- Build changes need `bun run build`, which includes the `visor` CLI. Docs-only changes need formatting and link checks, not the full suite.
- Review the final diff and report checks and blockers. Don't commit unless asked.
