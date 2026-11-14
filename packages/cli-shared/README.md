# @visor/cli-shared

The terminal UI, config, account usage, repository commands and managed workspaces that [`visor`](../../apps/cli/README.md) uses, and that a visor of your own builds on.

## Run, build and test

It's source the CLI builds; there's no `exports` map, and `@visor/cli-shared/*` resolves through each CLI project's `tsconfig.json` paths. From the repository root:

```sh
bun test apps/cli/ packages/cli-shared/ --parallel=4
bun run cli:compiler
```

## Where it fits

Only the CLI imports it, and visors built outside this repository. Visor's app never does.

## Building your own visor

A visor whose source lives outside this repository is an entry file that hands `runVisor` from `cli/visor` what makes it. `runVisor` answers Visor's machine interfaces from that, and runs the shared commands and terminal UI for everything else:

- `id` and `version`, which `visor capabilities` reports and which names its state folder
- `name`, optional, what Settings, Projects calls it, like `'Acme'`: one line of up to 32 printable characters
- `definition`, `loadConfig` and `status`, for the terminal UI, its config and `visor status`
- `providers`: `claimed`, providers for the repositories they claim, in order, and `generic` for every other repository; `managed/generic-provider` exports the one this repository's visor uses
- `commands`, its own commands beside the shared ones
- `deployJson`, which answers `visor deploy-json` and adds `deploy` to its capabilities, so Visor shows GitHub's Deploy tab
- `capabilities`, anything else it offers Visor

Its entry imports only this package and `@visor/shared`, through its own `tsconfig.json` paths to this checkout. Its npm packages are this checkout's copies: `link:` dependencies on the package folders in this checkout's `node_modules`, like `"react": "link:../visor/node_modules/react"`, which `bun install` makes symlinks. Its views and this package's terminal UI share module state in React (the hooks dispatcher), OpenTUI (React's app context, and renderables it checks by class) and TanStack Query (the client context), so a second copy of one of those breaks the terminal UI. `src/cli/visor.test.ts` builds one from `src/cli/visor.fixture.ts` and checks those hooks, so it's the contract an outside visor relies on.

Build it with this checkout's tooling, from the repository root:

```sh
VISOR_CLI_ENTRY=/path/to/my-visor/src/index.ts VISOR_CLI_OUT=/path/to/my-visor/bin/visor bun run cli:build
```

- `VISOR_CLI_ENTRY` is the absolute path to its entry file.
- `VISOR_CLI_OUT` is the absolute path the binary is written to, and it's required with `VISOR_CLI_ENTRY`. The build stops without it, or when it names `apps/cli/dist/visor`, so an outside visor never replaces this checkout's own, which Settings would then call this checkout's build.
- Before compiling, the React Compiler preflight lints this package from the repository root and the entry's folder from that folder, so the outside tree's own lint config applies.
- It compiles beside `VISOR_CLI_OUT` and moves the binary there only once it passes, so a failed build, such as one carrying two copies of one of those packages, leaves the visor that was there as it was.

Its own shell setup can define `visor_prerun`, which `apps/cli/bin/visor-wrapper.sh` calls with the arguments before each run.

To have Visor run it, set `VISOR_CLI_PATH` to the binary; the [CLI docs](../../apps/site/src/content/docs/docs/settings/cli.md#using-your-own-visor) cover what the app asks it.

## Docs

Managed workspaces, installation and shared state: [CLI internals](../../docs/internal/cli.md#shared-implementation).
