# @visor/app

Visor's dashboard: the web UI, the backend server and the desktop app, in one TanStack Start app on Bun.

## Run, build and test

From the repository root:

```sh
bun run dev              # http://127.0.0.1:3141, UI and API with hot reload
bun run dev:demo         # fixture data and no real services, on port 3142
bun run build            # the production build, plus typecheck, the CLI and the extension
bun run test             # every workspace's tests
bun run desktop:install  # build and install the macOS app from this checkout
bun run desktop:signing  # once per Mac: a local identity so installs keep macOS permissions
bun run storybook        # the shared controls and their states
```

`bun run db:generate` makes a migration after a schema change; see [testing](../../docs/internal/testing.md#database-migrations).

## Where it fits

It's the one app the others serve: it imports `@visor/editor`, `@visor/ui`, `@visor/brand` and `@visor/shared`, and never another app. Server code is in `src/server`, the web UI in `src/web`, the desktop shell in `desktop/`, and its build tooling in `src/build`. The design system for Claude's artifact is in `design-system/`.

## Docs

User docs are at [visor.chadlefort.com/docs](https://visor.chadlefort.com/docs/). For contributors, start with the [monorepo guide](../../docs/internal/monorepo.md), [testing](../../docs/internal/testing.md) and [`DESIGN.md`](../../DESIGN.md).
