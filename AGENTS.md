# Visor

Visor is your local development agent, a TanStack Start app on Bun built on Pi Durable.

## Read when relevant

- [Product contract](docs/internal/north-star.md) and [feature behavior](apps/site/src/content/docs/docs/), the published user docs
- [Workspace and server conventions](docs/internal/monorepo.md), package READMEs and the [contributor docs](docs/internal/README.md)
- [Forms, persisted state, and keyboard and Vim navigation](docs/internal/ui.md)
- [UI design](DESIGN.md) and [the design system](packages/design-system/README.md)
- [Testing](docs/internal/testing.md)

## Architecture

- Organize by feature. Server code lives in `apps/app/src/server` and web UI in `apps/app/src/web`. Repository-wide tooling goes in `tooling/`, an app's own build tooling in that app. `bun run check` enforces which apps and packages may import which.
- Pi Durable owns conversation persistence, recovery, scheduling and cancellation. Don't build parallel systems around it.
- One backend owns the SQLite database. Use the owned store and Drizzle for app data, and Pi Durable's APIs for its data. Generate and embed migrations, and never rewrite shipped ones or use schema push.
- TanStack Query owns server state, Router search params hold linkable state, and Zustand holds client state. Persist through the existing layer, not browser storage directly.
- Visor runs CLIs built from this checkout or bundled with the app, or the one `VISOR_CLI_PATH` names, never one found on PATH.

## Code

- Follow nearby code and the `personal-code-style` skill. Prefer direct solutions and established packages over generic machinery.
- Keep tests beside their source. No barrel files, compatibility forwarding modules or abandoned replacement code.
- Use Bun with the repository's scripts and lockfile. Use Bun APIs on the server and web-standard APIs in browser code. Don't upgrade global Bun.
- Use React Aria for web interactions, TanStack Form for forms, OpenTUI for terminal UI, and the design tokens `DESIGN.md` describes.
- Validate wire data with shared Zod schemas, through the existing Hono middleware and typed clients.
- New pages and sections use semantic structure and the shared layout components, so Vim navigation finds their panes. See keyboard navigation in `docs/internal/ui.md`.

## Safety

- Preserve the workflow and isolation rules in the product docs. They govern agents running inside Visor and don't restrict work on this repository.
- Keep credentials and server execution code out of client bundles. Never log secrets or file contents; server logs use LogTape.
- Require authentication beyond loopback. Preserve sandbox boundaries and Git-ignored file protections.
- Tests and development use fixtures, not paid models, live Jira, GitHub publication or workplace services.

## Validation

- `bun run check` runs what the tooling enforces: types, formatting, lint, health and dead code, a Fallow audit of the changed files, the React Compiler, size budgets and the commands the docs name. The commit hook runs it too. Fix what it reports instead of suppressing it. Split a function when its parts do separate jobs, not to fit the length limit.
- Test with `bun run test:affected` and `bun run test:browser:affected`, which run only what the change reaches. Run the whole suite only when the owner asks or a release is being prepared.
- Prove performance changes with `bun run bench --compare`, and build changes with `bun run build`. See [testing guidance](docs/internal/testing.md).
- Review the final diff and report checks and blockers. Don't commit unless asked.
