# @visor/app

Visor's web UI and backend server in one TanStack Start app on Bun, with the Linux and Windows apps that show the web UI in a window. The Mac app is a different one, in `apps/macos` and `packages/apple` ([how to work on it](../../docs/internal/ios-app.md#the-native-mac-app)).

## Run, build and test

From the repository root:

```sh
bun run dev              # http://127.0.0.1:3141, UI and API with hot reload
bun run dev:demo         # fixture data and no real services, on port 3142
bun run build            # the frame page and the production build, plus typecheck, the CLI and the extension
bun run test             # every workspace's tests
bun run mac:release --local-signing  # build the Mac app people download, as a DMG in apps/app/desktop-release
bun run desktop:signing  # once per Mac: a local identity so builds keep macOS permissions
bun run storybook        # the shared controls and their states
```

See [building the Mac app](https://visor.chadlefort.com/docs/install/from-source/#build-the-mac-app) for what `mac:release` needs.

Run `bun run db:generate` to generate a migration after a schema change. See [testing](../../docs/internal/testing.md#database-migrations).

## Where it fits

This is the main Visor app. It imports `@visor/editor`, `@visor/ui`, `@visor/brand`, `@visor/antigravity`, `@visor/frame-shared`, and `@visor/shared`, and never imports another app. Server code lives in `src/server`, the web UI in `src/web`, the web-based desktop app in `desktop/`, and build tooling in `src/build` (the design-system package lives in `packages/design-system/`).

## Docs

User docs live at [visor.chadlefort.com/docs](https://visor.chadlefort.com/docs/). For contributors, start with the [monorepo guide](../../docs/internal/monorepo.md), [testing](../../docs/internal/testing.md), and [`DESIGN.md`](../../DESIGN.md).
