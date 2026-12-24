# @visor/cli-shared

Shared terminal UI, config, AI usage, repository commands, and managed workspace code used by [`visor`](../../apps/cli/README.md) and external custom CLIs.

## Run, build and test

The CLI builds directly from this source. There is no `exports` map, so each CLI project resolves `@visor/cli-shared/*` through `tsconfig.json` paths. From the repository root:

```sh
bun test apps/cli/ packages/cli-shared/ --parallel=4
bun run cli:compiler
```

## Where it fits

Only `apps/cli` and external custom CLIs import this package. The main Visor app never imports it.

## Building your own visor

An external CLI is an entry file that passes its configuration to `runVisor` from `cli/visor`. `runVisor` handles Visor's machine interfaces and runs the shared commands and terminal UI.

- `id` and `version` appear in `visor capabilities`. `id` also names the CLI's state directory.
- `name` (optional) sets the display label in Settings, Projects (single line, up to 32 printable characters, such as `'Acme'`).
- `definition`, `loadConfig`, and `status` configure the terminal UI, config loading, and `visor status`. A worktree profile's `services` name what it starts in a VM, where `startCommand` can't run. A new worktree in a VM offers only the profiles that have them.
- `providers` configures `claimed` providers (checked in order for matching repositories) and a `generic` fallback. `managed/generic-provider` exports the default generic provider, which runs `astro dev` for a repository whose root `package.json` depends on `astro` and nothing for any other.
- `commands` registers extra subcommands alongside the shared ones.
- `skills` adds extra bundled skills (`SkillBundle[]` from `@visor/shared/skills/managed-skills`) to `visor skill` alongside Visor's own bundled skills.
- `deployJson` implements `visor deploy-json` and adds `deploy` to capabilities so Visor shows the GitHub Deploy tab.
- `capabilities` declares any extra capabilities exposed to Visor.

Import only `@visor/cli-shared` and `@visor/shared` via `tsconfig.json` paths pointing to this checkout. Link shared npm dependencies to this checkout's `node_modules` using `link:` entries (for example, `"react": "link:../visor/node_modules/react"`), which `bun install` resolves as symlinks.

Custom views and the terminal UI share singleton state in React (the hooks dispatcher), OpenTUI (React app context and renderable classes), and TanStack Query (client context). Duplicate copies of any of those break the terminal UI. `src/cli/visor.test.ts` builds a fixture CLI from `src/cli/visor.fixture.ts` to test these hooks.

Build an external CLI from this repository root:

```sh
VISOR_CLI_ENTRY=/path/to/my-visor/src/index.ts VISOR_CLI_OUT=/path/to/my-visor/bin/visor bun run cli:build
```

- `VISOR_CLI_ENTRY` is the absolute path to the external entry file.
- `VISOR_CLI_OUT` is the absolute output path and is required with `VISOR_CLI_ENTRY`. The build rejects a missing output path or `apps/cli/dist/visor` so an external build never overwrites this checkout's binary.
- Before compiling, the React Compiler preflight lints this package from the repo root and the entry directory from its own directory so local lint config applies.
- The build writes beside `VISOR_CLI_OUT` and moves the binary into place only on success, leaving the previous binary intact if compilation or duplicate-package checks fail.

External shell setups can define `visor_prerun`, which `apps/cli/bin/visor-wrapper.sh` invokes with the CLI arguments before each run. Set `VISOR_CLI_PATH` to point Visor at the compiled binary; see the [CLI docs](../../apps/site/src/content/docs/docs/settings/cli.md#using-your-own-visor).

## Docs

See [CLI internals](../../docs/internal/cli.md#shared-implementation) for managed workspaces, installation, and shared state.
