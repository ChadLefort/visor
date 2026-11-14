# visor CLI internals

How the `visor` CLI is built, what it offers Visor, how a visor of your own extends it, and the machine interfaces Visor calls. The user guide is the [CLI docs page](https://visor.chadlefort.com/docs/settings/cli/), which covers the terminal UI and the shared commands.

## Capabilities

This repository builds one `visor`, from `apps/cli/src/index.ts`, with the shared commands and managed workspaces for any repository through the generic provider. It reports the id `personal` and keeps its config and history in `~/.config/visor/personal/`. A visor built outside this repository on [`@visor/cli-shared`](../../packages/cli-shared/README.md#building-your-own-visor) can add commands, providers that claim repositories, deploys and other capabilities, and Visor runs it through [`VISOR_CLI_PATH`](#the-owners-own-visor).

The app never asks which visor it has. It asks what that visor offers, through `visor capabilities`, and shows a feature only when it's offered. The contract is `packages/shared/src/cli-capabilities.ts`, beside the managed protocol:

```json
{
  "version": 1,
  "cli": { "id": "personal", "name": "Visor", "version": "0.1.0" },
  "capabilities": ["workspaces", "environment-check"]
}
```

- `version` is the contract's, 1 from the start. A new capability or field is an addition to version 1, which older readers ignore; only a change an older reader would misread bumps it. The app reads a CLI on any other version as `unsupported`, and offers nothing beyond the managed protocol.
- A CLI from before the probe answers with an error or help text, which reads as `missing`: no extra capabilities until it's rebuilt.
- `workspaces` is the managed protocol, which every visor answers, and `environment-check` is `visor status`'s env file check, which every visor has. `runVisor` adds both, and `deploy` when the entry has a `deployJson`, so they can't disagree with what it does; an entry lists anything else it offers in `capabilities`, like `phone`, a client served to a phone through a provider's [phone mode](managed-protocol.md#phone-mode).
- `cli.name` is optional, an addition to version 1: one line of up to 32 printable characters that Settings, Projects shows as plain text. A name that breaks those rules is dropped and the rest of the answer still counts; an app from before it ignores the field, since the shape isn't strict, and shows the id. Capability ids the app doesn't know, from a newer CLI, are listed in Settings as they are and gate nothing.
- The app reads `version` first, so a newer version of any shape reads as `unsupported`, then checks version 1's shape.
- The backend asks once for each build of its visor, keyed by the binary's path, size and modification time, so `bun run cli:build` or an app update is asked again (`apps/app/src/server/cli/capabilities.ts`). A probe stopped by its 5-second timeout, or one that couldn't start, isn't remembered, so the next read asks again. `/api/tools` hands the list to the web, where `useCliOffers` gates the Deploy tab, along with which visor is in use and its raw answer, which Settings, Projects shows.

### The owner's own visor

`VISOR_CLI_PATH` in the backend's environment, which the desktop daemon loads from the owner's login shell, names a visor built elsewhere, and `cliExecutable` (`apps/app/src/server/cli/executable.ts`) returns it in place of the bundled or checkout copy. It has to be an absolute path to an existing executable file; anything else throws, with no fallback and no PATH lookup, and `~` isn't expanded. Every caller goes through `cliExecutable` or `cliBuild`, so capabilities, provider lookups, deploys, usage and managed workspaces all use it, and the build key follows the file. `BACKEND_ONLY_ENVIRONMENT` (`apps/app/src/server/processes/environment.ts`) unsets it, `VISOR_CLI_ENTRY` and `VISOR_CLI_OUT` in chats' shells and in `visor managed` runs, and the sandbox's allowlist never passes them. The sandbox opens the file it names only to read (`visorCliRules` in `apps/app/src/server/sandbox/profile.ts`), its target too when it's a link, since the backend runs it outside the sandbox. In a container workspace, a command that runs it with `managed` stays on the host whatever the file is called. Tests, Playwright runs and the demo unset all three however the shell that started them was set up, so they always run the checkout's own CLI or a stand-in a test passes; `bun run dev` and the installed app keep them. Building one outside this repository: [`@visor/cli-shared`](../../packages/cli-shared/README.md#building-your-own-visor).

Each entry also lists its managed providers: ones that claim a repository, tried in order, and a generic one for the rest. This repository's entry has only the generic one; a visor of your own decides which repositories its providers claim. `visor managed provider` reports the provider it picked, so the app never reads a repository's `package.json` itself. The backend asks it once per repository and build of the CLI, with a 10-second limit, and asks again after a failure (`createRepositoryProvider` in `apps/app/src/server/repositories/repositories.ts`). Tests and the demo pass `repositoryProvider` in `ApplicationOptions` instead.

## Build and install from a checkout

From the repo root:

```bash
bun install
bun run cli:build
bun run cli:install
```

`cli:build` writes `apps/cli/dist/visor`, and `bun run cli:install` links it into `~/.local/bin/visor`. `VISOR_CLI_OUT` writes the binary somewhere else, and `VISOR_CLI_ENTRY` builds an entry outside this repository instead; that one requires `VISOR_CLI_OUT`, so it never replaces `apps/cli/dist/visor`.

Source the wrapper so `visor wt create` can move you into the new worktree when you're not in Herdr or tmux. When the shell defines `visor_prerun`, the wrapper calls it with the arguments before each run, so a visor of your own can load what its commands need into the shell first:

```bash
source "$HOME/development/visor/apps/cli/bin/visor-wrapper.sh"
```

Install zsh completions with `visor completions > "$ZSH_CACHE_DIR/completions/_visor"`. Regenerate them after its commands change.

## Worktrees

```bash
visor wt create PROJ-123                 # local branch or ref
visor wt create PROJ-123 PROJ-123-fix    # ref, then worktree name
visor wt create origin PROJ-123          # from origin
visor wt remove PROJ-123-fix
```

Without arguments both open the TUI. A new worktree opens as a Herdr workspace or tmux session with nvim, a shell and pi; elsewhere the wrapper changes into it.

### Dev containers

Worktrees › Dev containers, or the leader keys `w d`, runs a worktree in a [dev container](dev-containers.md) through `visor managed`, the way Visor does. It lists this repository's worktrees with their runtime: running with its ports, stopped, on the host or not set up.

- Choose a worktree that isn't set up, or **New worktree…** to pick a branch and name with the create flow first. Pick its services when there are several, then `managed prepare` sets it up as a container, without the host install or checkout hooks `wt create` runs, and `managed start` starts it. Each step shows while it runs, then the services' URLs and ports, which Home's Worktrees lists too.
- A repository without `.devcontainer/devcontainer.json` or `.devcontainer.json` gets visor's generic Node 24 container, after you agree to it.
- A running container offers Restart, which stops and starts the same services, and Stop, which keeps its data; a stopped one offers Start. **Remove dev container…** asks first, then runs `managed remove`, which deletes its containers, network and data volumes and keeps the worktree and branch. Remove the worktree afterwards with Remove worktree, which the result offers.
- A worktree that ran on the host, with packages installed or managed services there, can't become a container. The view says why and offers a new worktree or Remove worktree.
- Without Docker running it says so, and `r` checks again. A failed command shows the CLI's message and the end of its output with credentials taken out, with `r` to retry.

## Machine interfaces

Visor calls these; they keep their own arguments and JSON output.

- `visor capabilities` prints what this visor offers Visor, as [above](#capabilities).

- `visor managed <command>` prepares worktrees and runs dev servers. Each request names its repository, by `sourceRepo` or `workspace`, and visor picks the provider for it: one a visor of your own claims it with, or the generic Astro and dev container provider. `visor managed provider` reports which. See [the managed contract](managed-protocol.md).
- Agents may recover their prepared host workspace's services through `visor managed restart`, using the reported checkout-built or bundled CLI. Restart preserves recorded ports and URLs; stop/start may reassign them. See [managed service recovery](managed-protocol.md#managed-service-recovery) for JSON input, service selection and ownership limits.
- `visor --ai-usage-json` returns sanitized account limits for one provider family, using visor's config. See [usage protocol v2](../../apps/cli/USAGE-PROTOCOL.md).
- `visor deploy-json`, for a visor whose entry has a `deployJson`, plans and dispatches deploys for Visor's Deploy tab. Its `options` answer names the targets: apps, environments in the order to show them, which environments are `production`, and each app's `kind` (`database`, `api` or `client`) for its icon. The request and event schemas are in `packages/shared/src/deploy.ts`. Workflow agents never deploy. The workflow guard (`visorDeploys` in `apps/app/src/server/workflow/command-analysis.ts`) refuses a command whose first word after the program is `deploy` or `deploy-json` when the program is:
  - `visor`, by any path, or this checkout's launcher, entry or `dev` script;
  - the file `VISOR_CLI_PATH` names: by its path or file name (in any letter case on a Mac), through a link to it, on PATH as the shell finds it or by path, or by the file it links to;
  - any JavaScript or TypeScript file run through `bun`, `bunx`, `npx`, `node` or `tsx`, or by its own path, which is how a visor of your own runs from its source, whatever its entry is called.

  It doesn't catch a copy of that file under another name, a script whose runner takes an option with a value before it (like `node -r ./shim.js src/index.js deploy`), or a deploy word that comes from a variable when the program isn't a visor. GitHub workflow dispatches are refused on their own, through `gh` and the API.

- `visor durable <start|status|stop|share|unshare>` manages the Visor backend, and `visor durable appearance [--theme ID]` prints the owner's appearance as JSON, choosing a theme first when given one.

## AI usage

`visor usage` shows provider limits laid out like the app's Usage page: the window closest to its limit, then each provider's windows, most used first, with when each resets. `m` shows the windows hidden by default, like Codex Spark's. Anthropic rate limits apply across all clients on the account. The CLI caches its last good result in `~/.cache/visor/anthropic-usage.json` for one minute, respecting `XDG_CACHE_HOME`. After a 429, retries back off for 1, 2, 4 minutes, up to 15 minutes, while showing cached numbers.

A Codex CLI login and Claude Code's credentials file are refreshed when they're about to expire, so neither has to be opened first. See [refreshing a Codex CLI login](../../apps/cli/USAGE-PROTOCOL.md#refresh-a-codex-cli-login) and [Claude Code's file](../../apps/cli/USAGE-PROTOCOL.md#refresh-claude-codes-credentials-file).

## Development

`bun bin/visor.ts` runs visor from source. Its entry, `src/index.ts`, hands one value, with its id, config, sections, managed providers and capabilities, to `runVisor`, which answers `capabilities`, dispatches Visor's machine interfaces and runs the commands. The id also names its state folder. The generic managed provider is `genericProvider` in `packages/cli-shared/src/managed/generic-provider.ts`. A shell may still export `VISOR_CLI` or `VISOR_EDITION` from when this repository had two builds; nothing reads them now.

See [shared CLI checks](#shared-implementation), [build and binary selection](managed-protocol.md#source-and-builds), and the [monorepo guide](monorepo.md). Shell wrappers and terminal links do not select the binary Visor runs.

## Shared implementation

`@visor/cli-shared` contains the OpenTUI UI, configuration, account usage, repository commands and managed-workspace implementation that [`visor`](../../apps/cli/README.md) uses and that a visor of your own builds on. It is a source workspace without an `exports` map: `@visor/cli-shared/*` resolves to `src/*` through the `tsconfig.json` paths of each CLI project. Visor's app never imports this package. What visors built outside this repository import from it, and from `@visor/shared`, `@visor/brand` and `@visor/testing`, is listed under `ignoreExports` in `.fallowrc.jsonc`, so dead-code checks keep it, and `tooling/outside-visor-surface.test.ts` fails when one of those is no longer exported.

### Managed workspaces

Managed request and result schemas live in [`packages/shared/src/managed-protocol.ts`](../../packages/shared/src/managed-protocol.ts); see [the protocol](managed-protocol.md). The CLI parser validates inputs and JSON results with those schemas. `managed exec` streams output and returns the child exit status.

Shared implementation is grouped under `src/managed/workspaces`, `src/managed/containers` and `src/managed/proxy`. `runManaged` asks the entry for the provider of the repository a request names: the first that claims it, or the generic one. A provider whose stack expects fixed proxy names declares them as `hosts` rather than shared code checking its name.

### Terminal installation

From the repository root:

```sh
bun install --frozen-lockfile
bun run cli:build
bun run cli:install
```

Installation links `apps/cli/dist/visor` into `~/.local/bin/visor`. Keep that directory on PATH and the checkout in place. Set `BIN_DIR` to choose another link directory.

Installation refuses to overwrite a regular file or another checkout's link. If replacing an old installation, inspect its target and remove only the confirmed old link first. No shell startup files are changed.

```sh
bun run cli:uninstall
```

Uninstall removes only this checkout's link, including a relative link or one whose built binary has been removed. It leaves other installations alone. Use the same `BIN_DIR` used for installation.

These links are for terminal use. Visor executes its own checkout-built or bundled binary, never a PATH replacement.

### Shared state and caches

CLI state lives under `$XDG_CONFIG_HOME/visor`, defaulting to `~/.config/visor`. Each visor keeps its config, history and saved commands in a subdirectory named for its id, `personal/` for this repository's. These do not overwrite the app's root `config.json`.

Every visor uses `managed-ports.json` and `managed-proxy/` directly under that Visor directory. Shared usage caches live under `$XDG_CACHE_HOME/visor`, defaulting to `~/.cache/visor`.

### Checks

Run `bun test apps/cli/ packages/cli-shared/ --parallel=4`, `bun run typecheck`, `bun run lint` and `bun run cli:compiler` from the repository root. There is one root formatter, statement-spacing pass, hook and credential-isolating test preload.
