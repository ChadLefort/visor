# visor

`visor` is Visor's command-line tool: worktrees, GitHub, AI usage and dev servers in your terminal, and the interface the app uses to prepare worktrees.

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

An app in `apps/`, built with its own tooling in `tooling/`. Its shared implementation is [`@visor/cli-shared`](../../packages/cli-shared/README.md), and it imports only that, `@visor/shared` and `@visor/brand`. The desktop app bundles a build of it, and Visor always runs that copy, the checkout's build or the one the owner names with `VISOR_CLI_PATH`, never one on PATH.

## Docs

Using it: [the visor CLI](https://visor.chadlefort.com/docs/settings/cli/). Its capabilities, building a visor of your own on it, the managed interface and the usage protocol: [CLI internals](../../docs/internal/cli.md) and [`USAGE-PROTOCOL.md`](USAGE-PROTOCOL.md).
