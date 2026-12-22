# Managed commands

`visor managed <command>` prepares worktrees and runs dev servers for Visor. Each command reads one JSON object on stdin and writes one JSON line (`{"ok":true,"result":...}` or `{"ok":false,"error":"..."}` with exit 1), except `exec`, which streams child output and returns its exit code.

Every request identifies a repo via `sourceRepo` (`provider`, `services`, `prepare`, `doctor`) or `workspace` (all others). The CLI selects the provider by trying repo-claiming providers in order before falling back to `generic`. This repo ships only `generic`; [custom visors](../../packages/cli-shared/README.md#building-your-own-visor) can add more. See [capabilities](cli.md#capabilities) for other CLI features.

## Commands

All paths are absolute POSIX paths, running on macOS and Linux. Full field definitions live in [shared schemas](#source-and-builds).

| Command    | Input                                                         | Result                                                           |
| ---------- | ------------------------------------------------------------- | ---------------------------------------------------------------- |
| `provider` | `{sourceRepo}`                                                | `{id, generic}`                                                  |
| `doctor`   | `{sourceRepo}`                                                | `{ok, problems}` against container plan                          |
| `services` | `{sourceRepo}`                                                | `[{id, kind, dependencies, setupFiles}]`                         |
| `prepare`  | `{sourceRepo, root, name, branch, setupFiles?, host?, mode?}` | `{workspace, branch, baseCommit, created?, copied?, installed?}` |
| `start`    | `{workspace, services, portRange?, host?, mode?}`             | `{services: [{service, port, origin}], container?, notes?}`      |
| `restart`  | `{workspace, services?}`                                      | Restarted services (host only)                                   |
| `phone`    | `{workspace, service}`                                        | `{service, port, urls}`                                          |
| `status`   | `{workspace}`                                                 | `{running, services, phone?, container?}`                        |
| `stop`     | `{workspace, services?}`                                      | `{stopped}`; `services` stops only those (host only)             |
| `remove`   | `{workspace}`                                                 | `{removed: true}`                                                |
| `exec`     | `{workspace, argv, cwd?}`                                     | Raw output and child exit code                                   |

- `portRange` defaults to 3000-3999 on the host and is omitted for containers.
- Endpoints report the real listening `port` even when `origin` is a proxy URL.

## Files visor keeps

Per-worktree state lives in the worktree Git dir (`git rev-parse --absolute-git-dir`), never the source tree:

- `managed.json` for services, ports, and phone servers
- `managed-<service>.log` and `managed-phone-<service>.log`
- `managed-routing.json` for the worktree's name, whether visor picked it, and the source repo name
- `managed-container.json` for the Compose project
- `managed-compose.json` and the generic provider's fallback `devcontainer.json`
- `managed-container.log` for failed infra/install output (secrets stripped)

Machine-wide state lives under `$XDG_CONFIG_HOME/visor` (default `~/.config/visor`) in `managed-ports.json` (locked port leases) and `managed-proxy/` (proxy routes). All visors share this config home; when moving an install, keep leases and recreate the proxy with the new bind mount.

## Host worktrees

- `prepare` creates `root/name` on `branch` from local `main` or `master` (no fetch) or reuses an existing worktree on that branch. It copies missing setup files without overwriting local edits and, when it has a lockfile, runs a frozen install with the package manager its `packageManager` field names (or its lockfile implies) unless `node_modules` exists.
- `start` adds dependencies, leases ports, starts each service in its own process group with `PORT`, and waits up to 3 minutes for all ports. Starting the same running set returns existing endpoints; if one exits early, the rest stop and its log tail is returned.
- `stop` and `remove` send SIGTERM to recorded process groups, SIGKILL after 10 s, and release ports (including phone servers).
- For missing or non-worktree directories, `stop`, `remove`, and `status` report nothing running; other commands error by name.
- Visor owns ticket associations, backend recovery, and stop timing. The CLI owns processes and resources.

### Managed service recovery

- `prepare_workspace` is the only way agents start services, so Visor records them, shows their URLs and starts them again later. Call it again only for that; it may restart services and reassign ports. A conversation that already has a worktree stays in it when nothing has the branch it asks for. Passing a branch already checked out in another worktree moves the conversation into that worktree, and a recorded worktree that no longer exists is made again.
- Always invoke the checkout or bundled CLI path returned by `prepare_workspace` (quoted for the shell), never a binary on PATH.
- After prep, agents may inspect, stop, and restart **only this workspace's managed host services** without asking (never create or remove worktrees).
- Check health with `managed status` (`{"workspace": "/absolute/path"}`) and inspect logs in the Git dir.
- `managed restart` (`{"workspace": "...", "services": ["api"]}`) restarts only those recorded services without dependencies (omit `services` for all), keeping env, ports, and URLs. `stop` plus `start` affects all services and may reassign ports.
- Restart fails without killing anything if a stopped service's port stays occupied after 2 s, and never touches `visor-managed-proxy`.
- Restart services after editing API code, migrations, or env files since dev servers may not reload them.
- Never kill arbitrary ports or other workspaces' services; report port conflicts and leave managed env files untouched.
- Restart is host-only. In container workspaces, recover with separate `managed stop` and `managed start` bash calls (which Visor runs on the host).

## Phone mode

- Providers with a `phone` hook advertise the `phone` capability. `generic` refuses, and containers refuse with "Phone mode isn't available for dev container worktrees yet."
- Phone servers bind `0.0.0.0` on a leased port in 3100-3199, returning a URL per non-internal IPv4 interface (reusing an active one if present).
- Requires running API ports and won't auto-start them (errors name the missing service, such as `Start api first.`).
- `status` reports phone servers separately from `running` and `services`. Stopping, removing, or restarting APIs with a different service set also stops phone servers.

## Named worktree URLs

- Every worktree gets a name the first time something needs one: `wt create`, `prepare`, `start`, or a CLI's terminal run through `withRoutes`. The repository's own checkout is `main`. A linked worktree takes the Jira key its branch starts with, else the branch as a DNS label (`branchHost`). `-2`, `-3` is added when another worktree of the repository, or of another clone with the same directory name, has it. Names are kept machine-wide in `managed-names.json` under one lock, so two worktrees naming themselves at once stay apart.
- `prepare` and `start` accept a DNS label `host`, which Visor's app sends only for an item's ticket key (`ticketHost`). It's a preference: another worktree's name gets a suffix, and it replaces a name visor picked. A host a caller gave stays across stop and remove; changing it on running containers requires stop then start.
- Origins are `http://<host>.<service>.<repo>.localhost` (using the source directory name), or `http://<host>.<name>.<domain>.localhost` for providers declaring `hosts`. When a start can't reach the proxy (Docker down, port 80 taken), its services use `http://127.0.0.1:<port>` and `notes` says why. There are two exceptions. A host stack already serving its names refuses and changes nothing, and a container of a provider with `hosts` fails.
- Container `start` and `status` always return `container: {project}`.
- Provider launches expose named origins in env vars while keeping `*_PORT` set to the real port.

### Shared proxy

- One Docker container, `visor-managed-proxy` (`traefik:v3.7.15`), starts under a machine-wide lock with the first start that routes. Managed stop and remove never stop it or its network.
- Route files are `managed-proxy/<key>.<service>.yaml`, one per service; an older single `<key>.yaml` is split on the first change. Comments record the worktree and, for a terminal run, the process serving it. A name a live terminal run serves stays with that run: managed stacks and later runs skip it, and only that run removes it. **Local addresses** on the CLI's Worktrees page offers to remove files whose process ended or whose stack stopped serving them, checking again before it deletes.
- Docker context selection picks the engine already holding the proxy (running before stopped), else the current reachable context, else any reachable context. `DOCKER_CONTEXT` or `DOCKER_HOST` overrides this. All managed Docker and Dev Containers commands use the chosen context so stacks share the proxy network.
- Binds `127.0.0.1:80`, except on Kiri where rootless engines publish `80:80` on all interfaces.
- Dashboard sits at `http://proxy.visor.localhost/dashboard/` (no TLS; three-label worktree hosts cannot collide).
- Host services bind all interfaces so Docker Desktop reaches them. Only requested apps and their dependencies get routes.
- Port 80 conflicts name the port; check `lsof` for another Traefik, web server, or Docker listener.

## Container mode

- `prepare` with `mode: "container"` locks the mode across stops and removals; `start` can assert it but never change it.
- Requires Docker Desktop with Compose, Node 20+ for `generic`, pinned `@devcontainers/cli` beside Visor's CLI (never `npx` or global), and `bash`, `setsid`, and `base64` in the image. Start from a clean worktree without host `node_modules`.
- Each worktree gets Compose project `visor-devcontainer-<repo>-<host>` (a hash before it has a name), labeling every container `pi.workspace=<worktree path>`. Commands refuse projects with foreign or unlabelled containers, and a shared lock serializes mutations.
- Providers can define a `ContainerPlan` (`packages/cli-shared/src/managed/provider.ts`) with `check` (for `prepare` and `doctor`), `restore`, `refresh`, and `notes`.
- Docker assigns ports on `127.0.0.1`. Changing the active service set requires `stop` first.

### The generic provider

- Runs the Dev Containers CLI pinned in `packages/cli-shared/package.json` against Compose-based `.devcontainer/devcontainer.json` or `.devcontainer.json`. Rejects nonempty `initializeCommand` (runs on host) and skips create/start/attach hooks (may prompt for credentials).
- Installs frozen dependencies by lockfile (Bun, pnpm, Yarn, or npm). Uses service id `astro-site` and runs `dev` with `--host 0.0.0.0` and `--port`.
- Configs must publish a Docker port; editor-only `forwardPorts` is insufficient.

### Credentials

- Cold installs pass registry logins over stdin only for registries named in the repo's `.npmrc` or `.yarnrc.yml`, sourced from `~/.npmrc` or `gh auth token` (GitHub Packages).
- Writes temporary credentials to `/dev/shm/managed-npmrc` and removes it on exit, failure, or cancellation.
- Credentials never enter argv, Docker env, images, generated configs, or saved state. Logs and errors scrub them and token-shaped strings.

### Cancellation and command supervision

An in-container Bash supervisor wraps installs and agent commands while the CLI sends a 500 ms heartbeat. Signals, closed stdin, 2 s without a heartbeat, or parent exit send SIGTERM to the command's process group, then SIGKILL 500 ms later (children leaving the process group escape it).

### Stop, remove and exec

- `stop` preserves containers, network, volumes, and initialization so the next start skips install, migration, and seed.
- `remove` runs `compose down --volumes --remove-orphans`. Run it before deleting the worktree so metadata stays available.
- `exec` requires a running container (in host worktrees it runs locally), passes `argv` literally without a TTY, and enforces a relative `cwd` inside the worktree. Protocol errors exit 2.
- Failed cleanups keep state for retry; failed starts stop owned containers while keeping volumes.

### VM mode

- `prepare` with `mode: "vm"` and an optional `vm` folder makes the worktree without a host install or checkout hooks. It records the VM's folder in `managed-vm.json` in the worktree's Git dir, and runs the frozen install inside the VM. Without `vm` it makes a devvm VM for the worktree's own folder. A chosen `vm` must already exist and hold the worktree. The mode is locked like container mode.
- `clone: true` makes a VM with its own copy of the folder's repository instead, for a chat that runs in the VM's own Visor. The provider's `vm` plan adds what the project needs there, and each step goes to stderr for the app to show. The `vm-copies` capability says a CLI can do this.
- `publish` opens the dev servers of a VM with its own copy on the host, at the same ports and proxy names. It refuses a port outside the `portRange` it's given. See [VMs](vms.md#what-a-vm-may-say).
- `start`, `restart`, `stop` and `status` use the host services code, but each service is a detached `visor vm exec` on the host that runs the launch inside the VM with `PORT` and the launch env. `devvm ports add` forwards its leased port to the same host port, so readiness checks, `local` URLs and proxy routes work as on the host. Stopping the host process stops the VM command through the heartbeat supervisor.
- `exec` runs argv in the VM at the same path. `remove` stops services and deletes the VM when it was made for this worktree alone, and succeeds when that VM is already gone.
- `phone` refuses VM worktrees.

### Limits and validation status

- Git and Jira/GitHub logins stay on the host, and copied env files may contain external config. Containers are dev environments, not network sandboxes.
- Forced cancellation was checked once on a throwaway Docker stack; fake-runner tests do not exercise live Docker or image pulls.

## Source and builds

- Schemas live in [`managed-protocol.ts`](../../packages/shared/src/cli/managed-protocol.ts) (`ManagedRequests`, `ManagedResults`, `ManagedReplySchema`) and [`managed-services.ts`](../../packages/shared/src/cli/managed-services.ts); both Visor and the CLI validate against them.
- Implementation lives in `packages/cli-shared/src/managed/{workspaces,containers,proxy}` and `generic-provider.ts`. Custom visors pass providers in their entry.
- `bun run cli:build` compiles with the React Compiler and fails on any diagnostic (`bun run build` includes it).
- Visor invokes `apps/cli/dist/visor` or its bundled copy, never PATH. `bun run cli:install` updates only the terminal symlink and refuses to overwrite other installs.
