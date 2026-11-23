# Managed commands

`visor managed <command>` prepares worktrees and runs dev servers for Visor. Each call reads one JSON object on stdin and, except for `exec`, writes one JSON line: `{"ok":true,"result":...}`, or `{"ok":false,"error":"..."}` with exit 1. `exec` streams the child's output and returns its exit code.

Every request names its repository, `sourceRepo` for `provider`, `services`, `prepare` and `doctor` and `workspace` for the rest. visor picks the provider, never the app: the providers that claim repositories, tried in order, then `generic`. This repository's visor has only `generic`; a [visor of your own](../../packages/cli-shared/README.md#building-your-own-visor) can add more. Other things a CLI can do are its [capabilities](cli.md#capabilities).

## Commands

Paths are absolute POSIX paths, and managed worktrees run on macOS and Linux. The [shared schemas](#source-and-builds) hold every field.

| Command    | Input                                                         | Result                                                           |
| ---------- | ------------------------------------------------------------- | ---------------------------------------------------------------- |
| `provider` | `{sourceRepo}`                                                | `{id, generic}`                                                  |
| `doctor`   | `{sourceRepo}`                                                | `{ok, problems}`, the repository against the container plan      |
| `services` | `{sourceRepo}`                                                | `[{id, kind, dependencies, setupFiles}]`                         |
| `prepare`  | `{sourceRepo, root, name, branch, setupFiles?, host?, mode?}` | `{workspace, branch, baseCommit, created?, copied?, installed?}` |
| `start`    | `{workspace, services, portRange?, host?, mode?}`             | `{services: [{service, port, origin}], container?, notes?}`      |
| `restart`  | `{workspace, services?}`                                      | The restarted services, host only                                |
| `phone`    | `{workspace, service}`                                        | `{service, port, urls}`                                          |
| `status`   | `{workspace}`                                                 | `{running, services, phone?, container?}`                        |
| `stop`     | `{workspace}`                                                 | `{stopped}`                                                      |
| `remove`   | `{workspace}`                                                 | `{removed: true}`                                                |
| `exec`     | `{workspace, argv, cwd?}`                                     | Raw output and the child's exit code                             |

- `portRange` defaults to 3000-3999 on the host. Omit it for containers.
- An endpoint keeps the real listening `port` even when `origin` is a proxy URL.

## Files visor keeps

All in the worktree's Git directory (`git rev-parse --absolute-git-dir`), never its source tree:

- `managed.json`, the services, ports and phone servers
- `managed-<service>.log` and `managed-phone-<service>.log`
- `managed-routing.json`, the saved host and source repository name
- `managed-container.json`, the container's Compose project
- `managed-compose.json` and the generic provider's fallback `devcontainer.json`
- `managed-container.log`, a failed infrastructure or install command's output, with secrets dropped

Machine-wide, under `$XDG_CONFIG_HOME/visor` (default `~/.config/visor`): `managed-ports.json`, the port leases under a file lock, and `managed-proxy/`, the proxy's routes. Every visor must share the same config home. When moving an installation, keep the leases and recreate the proxy with its new bind mount.

## Host worktrees

- `prepare` makes `root/name` on `branch` from local `main` or `master` without fetching, or reuses a worktree already on that branch. It copies setup files that exist in the source and are missing from the worktree, never replacing local edits, then installs with the lockfile's package manager unless `node_modules` is there.
- `start` adds dependencies, reserves ports and launches each service in its own process group with `PORT` set. It waits up to three minutes for every port. The same running set returns its existing endpoints. If one exits first, it stops the rest and returns the end of its log.
- `stop` and `remove` send SIGTERM to the recorded process groups, then SIGKILL after ten seconds, and release their ports, phone servers included.
- A folder that's gone or isn't a Git worktree: `stop`, `remove` and `status` say nothing runs there, and the other commands refuse it by name.
- Visor owns ticket and worktree associations, backend recovery and stop timing. The CLI owns its processes and resources.

### Managed service recovery

- Call `prepare_workspace` once. Calling it again can restart services and reassign their ports.
- Its report gives the checkout-built or bundled CLI path as a JSON string. Quote it for the shell, and never substitute one from PATH.
- After preparation, agents may inspect, start, stop and restart **only this workspace's managed host services** without asking. Creating or removing worktrees isn't part of that.
- Check readiness with `managed status` and `{ "workspace": "/absolute/path" }`, and read the logs in the Git directory.
- `managed restart` with `{ "workspace": "...", "services": ["api"] }` restarts only those recorded services, without their dependencies; omit `services` for all. It keeps the environment, ports and URLs. `stop` then `start` may assign new ports, and `stop` affects every recorded service.
- Restart fails, without signalling anyone, when a stopped service's port is still taken two seconds later. It never touches `visor-managed-proxy`.
- Restart a service after changing its API source, migrations or env files. Dev servers may not reload them.
- Never kill arbitrary ports or another workspace's services unless the owner asks. Report port conflicts instead, and keep managed env files intact.
- Restart is host only. In a container workspace, Visor runs `managed status`, `start` and `stop` on the host when each is its own bash call, so recover with stop then start.

## Phone mode

- A provider can serve a host client to a phone through its `phone` hook, and lists the `phone` capability. The generic provider has none and refuses. Containers refuse with "Phone mode isn't available for dev container worktrees yet."
- The phone server binds `0.0.0.0` on a port in 3100-3199 from the same leases, with a URL per non-internal IPv4 interface. An existing one returns its current port and URLs.
- It uses the worktree's running API ports and doesn't start them; the provider's error, like `Start api first.`, says which.
- `status` reports phone servers apart from `running` and `services`. Stop, remove and restarting APIs with another service set stop them too.

## Named worktree URLs

- `prepare` and `start` accept a DNS label `host`, like a lowercased ticket key. The first one is saved and can't change; stop and remove keep it. Adding one to running container services needs stop and start.
- With a host, origins are `http://<host>.<service>.<repo>.localhost`, the repo label taken from the source folder's name; without one, `http://127.0.0.1:<port>` and no proxy. A provider that declares `hosts` uses `http://<host>.<name>.<domain>.localhost` and requires a host for containers.
- Container `start` and `status` always include `container: {project}`.
- A provider's launches set the environment its apps read their named origins from, while `*_PORT` stays the real port.

### Shared proxy

- One Docker container, `visor-managed-proxy` (`traefik:v3.7.15`), started under a machine-wide lock when a start has a host. Managed stop and remove never stop it or its network.
- Its Docker context is the one whose engine holds it, running before stopped, so a current context on another engine can't make port 80 look taken. Without it anywhere, the current context while its engine answers, then any that does. Every managed docker and Dev Containers command runs there, since stacks join the proxy's networks. A `DOCKER_CONTEXT` or `DOCKER_HOST` in the environment wins.
- It binds `127.0.0.1:80`, except on Kiri, which publishes `80:80` on every interface: Kiri's engine runs as the user, and only root can bind a low port to one address.
- The dashboard is `http://proxy.visor.localhost/dashboard/`. Worktree hosts always have three labels, so none can take it. No TLS.
- Host services bind on all interfaces so Docker Desktop reaches them. Only requested apps and their dependencies get routes.
- A port 80 conflict error names the port. Look for another Traefik, web server or Docker binding with `lsof`.

## Container mode

- `mode: "container"` on `prepare` saves the mode, and later operations follow it, even after stop or removal. `start` may assert it but can't change it.
- Prerequisites: Docker Desktop with Compose; Node 20 or newer for the generic provider; the pinned `@devcontainers/cli` beside Visor's CLI, never `npx` or a global one; and `bash`, `setsid` and `base64` in the image. Start from a fresh worktree without host `node_modules`.
- Each worktree is its own Compose project, `visor-devcontainer-<host or hash>`, since a project's `down` removes all its containers. Every container carries `pi.workspace=<worktree path>`, and commands refuse projects with foreign or unlabelled containers. A shared lock serializes mutations.
- A provider can generate its own plan (`ContainerPlan` in `packages/cli-shared/src/managed/provider.ts`) with a `check` that `prepare` and `doctor` run, plus `restore`, `refresh` and `notes`.
- Docker assigns ports on `127.0.0.1`. Changing a running service set needs stop first.

### The generic provider

- Uses Dev Containers CLI 0.90.0 with `.devcontainer/devcontainer.json` or `.devcontainer.json`, Compose-based only. A nonempty `initializeCommand` is refused, since the CLI runs it on the host. Create, start and attach hooks are skipped because they can prompt for the owner's credentials.
- Installs by lockfile with Bun, pnpm, Yarn or npm, frozen. It keeps the `astro-site` service id and runs the `dev` script with `--host 0.0.0.0` and `--port`, which the script must accept.
- A config must publish a Docker port; editor-only `forwardPorts` isn't enough.

### Credentials

- A cold install gets registry logins over stdin, only for the registries the repository's own `.npmrc` or `.yarnrc.yml` names, since install scripts can read whatever they're given. They come from `~/.npmrc`, or `gh auth token` for GitHub Packages.
- The temporary npmrc lives at `/dev/shm/managed-npmrc` and goes when the install ends, fails or is cancelled.
- Credentials never enter argv, Docker's environment, images, generated config or saved state. Logs and errors drop them and anything token-shaped.

### Cancellation and command supervision

An in-container Bash supervisor runs installs and agent commands. The CLI sends a heartbeat every 500 ms. A signal, stdin closing, two seconds without a heartbeat or the CLI parent going away sends TERM to the command's group, then KILL 500 ms later. Children that leave the group are out of its reach.

### Stop, remove and exec

- `stop` keeps containers, network, volumes and initialization, so the next start skips install, migration and seed.
- `remove` runs `compose down --volumes --remove-orphans`. Remove before deleting the worktree, so cleanup still has its state.
- `exec` needs a running container; in a host worktree it runs in the checkout. `argv` is passed literally with no TTY, and `cwd` must be relative and stay inside. Protocol errors exit 2.
- A failed cleanup keeps its state for a retry. A failed start stops what it owns and keeps volumes.

### Limits and validation status

- Git and the owner's Jira and GitHub logins stay on the host. Copied env files may hold external settings. Containers are development environments, not network sandboxes.
- Forced cancellation was checked once with a throwaway Docker stack. Fake-runner tests don't cover live Docker or image pulls. See [Visor's routing and runtime limits](dev-containers.md).

## Source and builds

- Schemas: `ManagedRequests`, `ManagedResults` and `ManagedReplySchema` in [`managed-protocol.ts`](../../packages/shared/src/managed-protocol.ts), with shapes in [`managed-services.ts`](../../packages/shared/src/managed-services.ts). Visor and the CLI both validate with them.
- Implementation: `packages/cli-shared/src/managed/{workspaces,containers,proxy}`, and `generic-provider.ts` for the generic provider. A visor of your own supplies its providers in its entry.
- `bun run cli:build` compiles visor with the React Compiler, and any compiler diagnostic fails it. `bun run build` includes it.
- Visor runs the checkout's `apps/cli/dist/visor` or the bundled copy, never one on PATH. `bun run cli:install` only changes the terminal symlink, and refuses to overwrite another installation.
