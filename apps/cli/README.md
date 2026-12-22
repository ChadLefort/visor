# visor

Command-line tool for chats, worktrees, GitHub, AI usage, and dev servers, and the interface the Visor app calls to prepare worktrees.

## Run, build and test

From the repository root:

```sh
bun run cli:build        # apps/cli/dist/visor
bun run cli:install      # link it into ~/.local/bin
bun run --cwd apps/cli dev   # run from source
bun test apps/cli/ packages/cli-shared/ --parallel=4
bun run cli:compiler     # React Compiler check, also part of bun run check
```

## Where it fits

This app lives in `apps/` and builds with tooling in `tooling/`. Its shared code lives in [`@visor/cli-shared`](../../packages/cli-shared/README.md), and it imports only `@visor/cli-shared`, `@visor/shared`, and `@visor/brand`. The desktop app bundles a build of `visor`, and Visor always runs that bundled copy, this checkout's build, or the path in `VISOR_CLI_PATH`, never a binary on `PATH`.

## Docs

See [the visor CLI](https://visor.chadlefort.com/docs/settings/cli/) for usage. See [CLI internals](../../docs/internal/cli.md) and [`USAGE-PROTOCOL.md`](USAGE-PROTOCOL.md) for capabilities, building a custom CLI, the managed interface, and the usage protocol.
