# Managed commands

`visor managed <command>` prepares worktrees and runs dev servers for Visor. Each command reads one JSON object on stdin and writes one JSON line (`{"ok":true,"result":...}` or `{"ok":false,"error":"..."}` with exit 1), except `exec`, which streams child output and returns its exit code.

Every request identifies a repo via `sourceRepo` (`provider`, `services`, `prepare`, `doctor`) or `workspace` (all others). The CLI selects the provider by trying repo-claiming providers in order before falling back to `generic`. This repo ships only `generic`; [custom visors](../../packages/cli-shared/README.md#building-your-own-visor) can add more. See [capabilities](cli.md#capabilities) for other CLI features.

## Commands

All paths are absolute POSIX paths, running on macOS and Linux. Full field definitions live in [shared schemas](#source-and-builds).

| Command    | Input                                                                             | Result                                                                 |
| ---------- | --------------------------------------------------------------------------------- | ---------------------------------------------------------------------- |
| `provider` | `{sourceRepo}`                                                                    | `{id, generic}`                                                        |
| `doctor`   | `{sourceRepo}`                                                                    | `{ok, problems}` against the provider's VM plan                        |
| `services` | `{sourceRepo}`                                                                    | `[{id, kind, dependencies, setupFiles}]`                               |
| `prepare`  | `{sourceRepo, root, name, branch, base?, setupFiles?, host?, mode?, vm?, clone?}` | `{workspace, branch, baseCommit?, created?, copied?, installed?, vm?}` |
| `start`    | `{workspace, services, portRange?, host?, mode?}`                                 | `{services: [{service, port, origin}], notes?}`                        |
| `publish`  | `{workspace, portRange}`                                                          | `{services: [{service, port, origin}]}`                                |
| `restart`  | `{workspace, services?}`                                                          | Restarted services                                                     |
| `phone`    | `{workspace, service}`                                                            | `{service, port, urls}`                                                |
| `status`   | `{workspace}`                                                                     | `{running, services, phone?}`                                          |
| `stop`     | `{workspace, services?}`                                                          | `{stopped}`; `services` stops only those                               |
| `remove`   | `{workspace}`                                                                     | `{removed: true}`                                                      |
| `exec`     | `{workspace, argv, cwd?, detached?}`                                              | Raw output and child exit code                                         |

- `start`'s `portRange` defaults to 3000-3999. `publish` has no default.
- `base` is what a new branch starts from, and what `baseCommit` compares with. Without it, that's the repository's default branch.
- `exec` also takes its JSON as an argument, for a process without stdin.
- `remove` leaves the worktree itself in place. The caller removes it with Git afterwards, as `removeWithServices` does for the CLI.
- Endpoints report the real listening `port` even when `origin` is a proxy URL.

## Files visor keeps

Per-worktree state lives in the worktree Git dir (`git rev-parse --absolute-git-dir`), never the source tree:

- `managed.json` for services, ports, and phone servers
- `managed-<service>.log` and `managed-phone-<service>.log`
- `managed-routing.json` for the worktree's name, whether visor picked it, and the source repo name
- `managed-vm.json` for the folder of the VM it runs in, with `unfinished` until preparing it succeeds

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
- Restart stops the chosen services first. If one of their ports is still taken after 2 s, it fails with those services stopped and leaves the process on that port alone. It restarts `visor-managed-proxy` only when the proxy doesn't serve the routes in time.
- Restart services after editing API code, migrations, or env files since dev servers may not reload them.
- Never kill arbitrary ports or other workspaces' services; report port conflicts and leave managed env files untouched.

## Phone mode

- Phone mode needs a `phone` hook on the provider, and `phone` in the `capabilities` of the CLI's entry. The hook alone doesn't advertise it. `generic` refuses, and so do VM worktrees.
- Phone servers bind `0.0.0.0` on a leased port in 3100-3199, returning a URL per non-internal IPv4 interface (reusing an active one if present).
- Requires running API ports and won't auto-start them (errors name the missing service, such as `Start api first.`).
- `status` reports phone servers separately from `running` and `services`. Stopping, removing, or restarting APIs with a different service set also stops phone servers.

## Named worktree URLs

- Every worktree gets a name the first time something needs one: `wt create`, `prepare`, `start`, or a CLI's terminal run through `withRoutes`. The repository's own checkout is `main`. A linked worktree takes the Jira key its branch starts with, else the branch as a DNS label (`branchHost`). `-2`, `-3` is added when another worktree of the repository, or of another clone with the same directory name, has it. Names are kept machine-wide in `managed-names.json` under one lock, so two worktrees naming themselves at once stay apart.
- `prepare` and `start` accept a DNS label `host`, which Visor's app sends only for an item's ticket key (`ticketHost`). It's a preference: another worktree's name gets a suffix, and it replaces a name visor picked. A host a caller gave stays across stop and remove.
- Origins are `http://<host>.<service>.<repo>.localhost` (using the source directory name), or `http://<host>.<name>.<domain>.localhost` for providers declaring `hosts`. When a start can't reach the proxy (Docker down, port 80 taken), its services use `http://127.0.0.1:<port>` and `notes` says why. A host stack already serving its names refuses instead and changes nothing.
- Provider launches expose named origins in env vars while keeping `*_PORT` set to the real port.

### Shared proxy

- One Docker container, `visor-managed-proxy` (`traefik:v3.7.15`), starts under a machine-wide lock with the first start that routes. Managed stop and remove never stop it.
- Route files are `managed-proxy/<key>.<service>.yaml`, one per service; an older single `<key>.yaml` is split on the first change. Comments record the worktree and, for a terminal run, the process serving it. A name a live terminal run serves stays with that run: managed stacks and later runs skip it, and only that run removes it. **Local addresses** on the CLI's Worktrees page offers to remove files whose process ended or whose stack stopped serving them, checking again before it deletes.
- Docker context selection picks the engine already holding the proxy (running before stopped), else the current reachable context, else any reachable context. `DOCKER_CONTEXT` or `DOCKER_HOST` overrides this. Every Docker command for the proxy uses the chosen context.
- Binds `127.0.0.1:80`, except on Kiri where rootless engines publish `80:80` on all interfaces.
- Dashboard sits at `http://proxy.visor.localhost/dashboard/` (no TLS; three-label worktree hosts cannot collide).
- Astro servers bind `127.0.0.1` on macOS, where the engines forward `host.docker.internal` to the host's loopback, and all interfaces on Linux, where they don't. Only requested apps and their dependencies get routes.
- Port 80 conflicts name the port; check `lsof` for another Traefik, web server, or Docker listener.

## VM mode

- `prepare` with `mode: "vm"` and an optional `vm` folder makes the worktree without a host install or checkout hooks. It records the VM's folder in `managed-vm.json` in the worktree's Git dir, and runs the frozen install inside the VM. Without `vm` it makes a devvm VM for the worktree's own folder. Unless the VM has its own copy, it first turns the project's Git hooks off in that worktree, since code in the VM can change what they run (`skipProjectHooks` in `packages/shared/src/git/project-hooks.node.ts`). Visor's own push hook stays. `start` and `restart` finish a setup that didn't, or whose data went with a rebuild, before they start anything. A chosen `vm` must already exist and hold the worktree. The mode stays the same across stops and removals; `start` can assert it but never change it.
- `clone: true` makes a VM with its own copy of the folder's repository instead, for a chat that runs in the VM's own Visor. The provider's `vm` plan adds what the project needs there, and each step goes to stderr for the app to show. The `vm-copies` capability says a CLI can do this.
- `publish` gives the dev servers of a VM's copy and of each worktree inside it their proxy names here, at the same ports. It refuses a port outside the `portRange` it's given. See [VMs](vms.md#what-a-vm-may-say).
- `start`, `restart`, `stop` and `status` use the host services code, but each service is a detached `visor managed exec` on the host that runs the launch inside the VM with `PORT` and the launch env. `devvm ports add` forwards all their leased ports to the same host ports in one call, and stopping them takes the ports out again, so readiness checks, `local` URLs and proxy routes work as on the host. Stopping the host process stops the VM command through the heartbeat supervisor.
- `exec` runs argv in the VM at the same path. For a VM with its own copy, `remove` first fetches its commits and fast-forwards the branch here, then deletes the VM. If either is refused, everything stays and keeps running. Otherwise `remove` stops services and deletes the VM when it was made for this worktree alone, and succeeds when that VM is already gone. The project's Git hooks then run in the worktree again. Deleting a VM can start it to save its agents' history first, so the server waits up to 15 minutes.
- Each install gets [the owner's registry logins](vms.md#registry-logins) as placeholders.
- Commands run under a Bash supervisor in the VM while the CLI sends a heartbeat every 500 ms. A signal, closed stdin, 2 s without a heartbeat or the parent's exit sends SIGTERM to the command's process group, then SIGKILL 500 ms later. A child that leaves the process group escapes it.
- Protocol errors from `exec` exit 2, and its `cwd` stays inside the worktree. It runs commands only in a VM, so in a host worktree it fails with exit 2.

## Worktrees inside a VM's copy

The Visor in the VM runs these as host worktrees with the provider's `vm` plan.

- **Databases and emulators** are shared. The plan's `support` and `refresh` run from the folder of the VM's copy, at ports kept in its `.git/managed-support.json`, and only when nothing listens there. Stopping or removing a worktree leaves them running, and they stop with the VM. `restore` and `initialize` run once per VM.
- **Dev server ports** are each worktree's own, from the VM's range. That range is open from the moment the VM connects, so a start or stop changes no port forwarding.
- **Names** are `<ticket>-vm.<service>.<repo>.localhost`, or `<ticket>-<name>` in the VM of a worktree called `<name>`. The ending keeps them apart from the worktrees on this computer, and `publish` refuses a name without it.

## Source and builds

- Schemas live in [`managed-protocol.ts`](../../packages/shared/src/cli/managed-protocol.ts) (`ManagedRequests`, `ManagedResults`, `ManagedReplySchema`) and [`managed-services.ts`](../../packages/shared/src/cli/managed-services.ts); both Visor and the CLI validate against them.
- Implementation lives in `packages/cli-shared/src/managed/{workspaces,vms,proxy,docker}` and `generic-provider.ts`. Custom visors pass providers in their entry.
- `bun run cli:build` compiles with the React Compiler and fails on any diagnostic (`bun run build` includes it).
- Visor invokes `apps/cli/dist/visor` or its bundled copy, never PATH. `bun run cli:install` updates only the terminal symlink and refuses to overwrite other installs.
