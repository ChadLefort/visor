# visor CLI internals

How the `visor` CLI is built, what it tells Visor, and the machine interfaces Visor calls. The user guide is the [CLI docs page](https://visor.chadlefort.com/docs/settings/cli/).

## Capabilities

This repository builds one `visor`, from `apps/cli/src/index.ts`, with the shared commands and the generic managed provider. Its id is `default`, so its config and history live in `~/.config/visor/default/`. A visor built elsewhere on [`@visor/cli-shared`](../../packages/cli-shared/README.md#building-your-own-visor) can add commands, providers, deploys and other capabilities, and Visor runs it through [`VISOR_CLI_PATH`](#using-your-own-visor).

The app never asks which visor it has, only what it offers, through `visor capabilities`, and shows a feature only when it's offered. The contract is `packages/shared/src/cli-capabilities.ts`:

```json
{
  "version": 1,
  "cli": { "id": "default", "name": "Visor", "version": "0.1.0" },
  "capabilities": ["workspaces", "environment-check"]
}
```

- Add fields and capabilities to version 1, which older readers ignore. Bump `version` only for a change an older reader would misread.
- The app reads `version` first. Any other version reads as `unsupported`, and a CLI that answers with an error or help text reads as `missing`. Either way the app offers nothing beyond the managed protocol.
- `runVisor` adds `workspaces` and `environment-check` itself, and `deploy` when the entry has a `deployJson`, so they can't disagree with what it does. An entry lists anything else, like `phone` for a provider's [phone mode](managed-protocol.md#phone-mode).
- `cli.name` is optional, one plain line of up to 32 characters; a bad one is dropped. Unknown capabilities gate nothing.
- The backend asks once per build, keyed by the binary's path, size and modification time (`apps/app/src/server/cli/capabilities.ts`). A probe that times out (5 seconds) or can't start isn't cached. `/api/tools` hands the answer to the web, where `useCliOffers` gates the Deploy tab.

### Using your own visor

`VISOR_CLI_PATH` in the backend's environment names a visor built elsewhere, and `cliExecutable` (`apps/app/src/server/cli/executable.ts`) returns it in place of the bundled or checkout copy.

- It must be an absolute path to an existing executable. Anything else throws, with no fallback, PATH lookup or `~` expansion.
- Every caller goes through `cliExecutable` or `cliBuild`, so capabilities, providers, deploys, usage and managed workspaces all use it.
- `BACKEND_ONLY_ENVIRONMENT` (`apps/app/src/server/processes/environment.ts`) unsets it, `VISOR_CLI_ENTRY` and `VISOR_CLI_OUT` in chats' shells and `visor managed` runs, and the sandbox never passes them. The sandbox may only read the file (`visorCliRules` in `apps/app/src/server/sandbox/profile.ts`), since the backend runs it outside the sandbox.
- In a container workspace, a command that runs it with `managed` stays on the host whatever the file is called.
- Tests, Playwright and the demo unset all three, so they run the checkout's CLI or a stand-in the test passes. `bun run dev` and the installed app keep them.

Each entry lists its managed providers: ones that claim a repository, tried in order, then the generic one. `visor managed provider` reports the pick, so the app never reads a repository's `package.json`. The backend asks once per repository and CLI build, with a 10-second limit, and asks again after a failure (`createRepositoryProvider` in `apps/app/src/server/repositories/repositories.ts`). Tests and the demo pass `repositoryProvider` in `ApplicationOptions`.

## Build and install

```sh
bun install --frozen-lockfile
bun run cli:build
bun run cli:install
```

- `cli:build` writes `apps/cli/dist/visor`. `VISOR_CLI_OUT` writes it elsewhere, and `VISOR_CLI_ENTRY` builds an outside entry, which requires `VISOR_CLI_OUT` so it never replaces `apps/cli/dist/visor`.
- `cli:install` links the binary into `~/.local/bin/visor`, or `BIN_DIR`. It refuses to overwrite a regular file or another checkout's link and changes no shell startup files. `bun run cli:uninstall` removes only this checkout's link; use the same `BIN_DIR`.
- These links are for your terminal. Visor runs its own checkout-built or bundled binary, never one from PATH.
- Source `apps/cli/bin/visor-wrapper.sh` so `visor wt create` can move you into the new worktree outside Herdr or tmux. If the shell defines `visor_prerun`, the wrapper calls it with the arguments before each run.
- Install completions with `visor completions > "$ZSH_CACHE_DIR/completions/_visor"` and regenerate them when commands change.

## Worktrees and dev containers

The [CLI docs page](https://visor.chadlefort.com/docs/settings/cli/) covers `visor wt` and the TUI. Worktrees › Dev containers runs a worktree in a [dev container](dev-containers.md) through `visor managed`, the way Visor does, without `wt create`'s host install or checkout hooks. A repository without `.devcontainer/devcontainer.json` or `.devcontainer.json` gets the generic Node 24 container after you agree, and a worktree that already ran on the host can't become a container.

## Machine interfaces

Visor calls these, and each keeps its own arguments and JSON.

- `visor capabilities`, [above](#capabilities).
- `visor managed <command>` prepares worktrees and runs dev servers, for the provider that claims the repository named by `sourceRepo` or `workspace`. See [the managed contract](managed-protocol.md). Agents may restart their own host workspace's services with `visor managed restart`, which keeps ports and URLs; see [managed service recovery](managed-protocol.md#managed-service-recovery).
- `visor --ai-usage-json` returns sanitized account limits for one provider family. See [usage protocol v2](../../apps/cli/USAGE-PROTOCOL.md).
- `visor durable <start|status|stop|share|unshare>` manages the backend, and `visor durable appearance [--theme ID]` prints the owner's appearance as JSON.
- `visor mcp-bridge` relays an agent's MCP calls on stdin and stdout to the backend's `/mcp/agent` endpoint, with the URL and token from `VISOR_MCP_URL` and `VISOR_MCP_TOKEN`. It is the `mcp-bridge` capability. See [Antigravity](antigravity.md#visors-tools-over-mcp).
- `visor deploy-json` plans and dispatches deploys for the Deploy tab, for an entry with a `deployJson`. Schemas are in `packages/shared/src/deploy.ts`.

Workflow agents never deploy. `visorDeploys` in `apps/app/src/server/workflow/command-analysis.ts` refuses `deploy` or `deploy-json` as the first word after:

- `visor` by any path, or this checkout's launcher, entry or `dev` script;
- the file `VISOR_CLI_PATH` names, by path, file name (any case on a Mac), link, or PATH lookup;
- any JavaScript or TypeScript file run through `bun`, `bunx`, `npx`, `node` or `tsx`, or by its own path.

It misses a renamed copy of that file, a runner option with a value before the script (`node -r ./shim.js src/index.js deploy`), and a deploy word from a variable when the program isn't a visor. `gh` and API workflow dispatches are refused separately.

## AI usage

`visor usage` lays out provider limits like the app's Usage page. Anthropic limits are per account across all clients, so the CLI caches its last good result in `~/.cache/visor/anthropic-usage.json` (respecting `XDG_CACHE_HOME`) for a minute, and after a 429 backs off 1, 2, 4 and up to 15 minutes while showing cached numbers. Other providers are read through the pi-usage extension in the CLI's own Pi session (`packages/cli-shared/src/features/ai-usage/pi-usage`).

## Shared implementation

`@visor/cli-shared` holds the OpenTUI UI, config, usage, repository commands and managed workspaces that [`visor`](../../apps/cli/README.md) and outside visors build on.

- It has no `exports` map. `@visor/cli-shared/*` resolves to `src/*` through each CLI project's `tsconfig.json` paths. The app never imports it.
- What outside visors import from it and from `@visor/shared`, `@visor/brand` and `@visor/testing` is listed under `ignoreExports` in `.fallowrc.jsonc`, and `tooling/outside-visor-surface.test.ts` fails when one stops being exported.
- `bun bin/visor.ts` runs visor from source. The entry hands its id, config, sections, providers and capabilities to `runVisor`. The generic provider is `genericProvider` in `packages/cli-shared/src/managed/generic-provider.ts`.
- Managed schemas live in [`packages/shared/src/managed-protocol.ts`](../../packages/shared/src/managed-protocol.ts), and the CLI validates inputs and results with them. Code sits under `src/managed/workspaces`, `containers` and `proxy`. A provider that needs fixed proxy names declares them as `hosts` rather than shared code checking its name.
- State lives under `$XDG_CONFIG_HOME/visor` (default `~/.config/visor`), one subfolder per visor id, never in the app's root `config.json`. All visors share `managed-ports.json` and `managed-proxy/` there. Usage caches live under `$XDG_CACHE_HOME/visor`.

### Checks

Run `bun test apps/cli/ packages/cli-shared/ --parallel=4`, `bun run typecheck`, `bun run lint` and `bun run cli:compiler` from the repository root, so the credential-isolating preload applies.
