# Managed commands

`visor managed <command>` lets Visor prepare worktrees and run dev servers. Each call reads one JSON object on stdin. Except for `exec`, it writes one JSON line:

```json
{ "ok": true, "result": { "removed": true } }
```

Failures return `{"ok":false,"error":"…"}` and exit 1. `exec` streams the child process output instead.

Every request names its repository: `sourceRepo` for `provider`, `services`, `prepare` and `doctor`, `workspace` for the rest. visor picks the provider for that repository, and the app never does. Each visor lists providers that claim repositories, tried in order, and a generic one for the rest. This repository's visor has only the generic provider, named `generic`; a [visor of your own](../../packages/cli-shared/README.md#building-your-own-visor) can add providers that claim the repositories it knows. `provider` says which one visor picked.

Which of these a CLI can do at all, beside the managed protocol every visor answers, is its [capabilities](cli.md#capabilities).

- [Prepare and run host services](#host-worktrees)
- [Recover this workspace's managed services](#managed-service-recovery)
- [Open a client on a phone](#phone-mode)
- [Use named URLs](#named-worktree-urls)
- [Prepare containers](#container-mode)
- [Stop, remove or execute in containers](#stop-remove-and-exec)

## Request and result fields

`?` marks an optional field. Paths in `workspace`, `sourceRepo` and `root` must be absolute POSIX paths. Managed worktrees run on macOS and Linux.

| Command    | Input                                                         | Result                                                                           |
| ---------- | ------------------------------------------------------------- | -------------------------------------------------------------------------------- |
| `provider` | `{sourceRepo}`                                                | `{id, generic}`, the provider visor picked and whether it's the generic one      |
| `doctor`   | `{sourceRepo}`                                                | `{ok, problems: string[]}`, checks the repository against the container plan     |
| `services` | `{sourceRepo}`                                                | `[{id, kind, dependencies, setupFiles}]`                                         |
| `prepare`  | `{sourceRepo, root, name, branch, setupFiles?, host?, mode?}` | `{workspace, branch, baseCommit, created?, copied?, installed?}`                 |
| `start`    | `{workspace, services, portRange?, host?, mode?}`             | `{services: [{service, port, origin}], container?: {project}, notes?: string[]}` |
| `restart`  | `{workspace, services?: string[]}`                            | `{services: [{service, port, origin}]}` for restarted services, host only        |
| `phone`    | `{workspace, service}`                                        | `{service, port, urls: string[]}`, host clients of a provider that offers it     |
| `status`   | `{workspace}`                                                 | `{running, services, phone?: [{service, port, urls}], container?: {project}}`    |
| `stop`     | `{workspace}`                                                 | `{stopped}`                                                                      |
| `remove`   | `{workspace}`                                                 | `{removed: true}`                                                                |
| `exec`     | `{workspace, argv: string[], cwd?: string}`                   | Raw stdout/stderr and command exit code, no JSON envelope                        |

- `mode` is `host` or `container`. See [mode persistence](#container-mode).
- `portRange` is `{min, max}` with integer bounds from 1024 through 65535 and `min <= max`. Host mode defaults to 3000-3999; omit it for containers.
- Service `kind` is `api` or `client`; `dependencies` and `setupFiles` are string arrays. Endpoints retain the real listening `port` even when `origin` is a proxy URL.
- Prepare's `created` is a boolean, `copied` a string array and `installed` a string. `setupFiles` defaults to `[]`. `name` matches `^[\w.-]+$`; `branch` matches `^[\w./-]+$`.
- `stopped` is a nonnegative process/service count. Status `phone` may be omitted on the wire; the shared schema defaults it to `[]`.

## Host worktrees

### Prepare a worktree

`prepare` creates `root/name` on `branch` from local `main` or `master`, without fetching. It reuses a worktree already on that branch. `baseCommit` is the branch's merge-base with the default branch.

Preparation copies requested and service-specific setup files only when they exist in the source repository and are missing from the worktree. It then installs with the lockfile's package manager. Reusing a worktree with `node_modules` skips installation.

Each service names the setup files it needs, such as an API's `.env` files. Repeating `prepare` backfills missing files without replacing local edits.

### Start and stop services

`start` adds dependencies and reserves free ports before launching each service in its own process group with `PORT` set. It waits up to three minutes for every port to listen. The same running service set returns its existing endpoints. If a service exits first, the CLI stops the rest and returns the end of its log.

Host `stop` sends SIGTERM to recorded process groups, then SIGKILL after ten seconds. It releases their ports and includes phone servers in `stopped`. Host `remove` does the same cleanup and returns `{removed: true}`.

Managed state lives in the worktree's Git folder, so `stop`, `remove` and `status` for a folder that's gone or isn't a Git worktree, like one whose repository moved, answer that nothing runs there. `start`, `restart`, `phone`, `exec` and `prepare` refuse such a folder by name.

### Managed service recovery

Call `prepare_workspace` once for initial setup, not to restart. Calling it again can stop and start services and reassign their ports. Its report gives the absolute checkout-built or bundled CLI path as a JSON string, not a shell command. Use that executable, properly quoted for the shell, never a substitute from PATH.

After preparation, agents may inspect/start/stop/restart **only this workspace's managed host services** without asking again. Worktree creation and removal are not part of this permission. Check readiness with `managed status` and JSON stdin `{ "workspace": "/absolute/path/to/worktree" }`; inspect the logs in the worktree's Git directory for failures. Existing `managed start` and `managed stop` remain available; stop affects all recorded services, not a selected subset.

For host workspaces, `visor managed restart` reads:

```json
{ "workspace": "/absolute/path/to/worktree", "services": ["api"] }
```

Omit `services` to restart all recorded services. Otherwise, restart affects only those recorded IDs, without adding or restarting dependencies. The result lists only the restarted services. If a stopped service's port is still taken two seconds later, restart fails without signalling its new owner. It never recreates or restarts the global `visor-managed-proxy`. Restart preserves the managed environment, recorded ports and URLs. Stop/start may assign new ports; use start for services not yet recorded.

After changing API source, migrations or env files, restart that service; dev servers may not reload them.

Never kill arbitrary ports or another workspace's services unless the owner asks. Report unrelated port conflicts rather than killing processes or changing endpoints. Keep managed env files intact.

Restart supports host mode only. In a container workspace, Visor runs the CLI's `managed status`, `start` and `stop` on the host when they're a bash call of their own, so the agent recovers container services with stop, then start.

### State and port reservations

State and logs live in the worktree's Git directory, found with `git rev-parse --absolute-git-dir`:

- `managed.json`
- `managed-<service>.log`

Every visor shares `$XDG_CONFIG_HOME/visor/managed-ports.json`, defaulting to `~/.config/visor/managed-ports.json`, under a file lock. Managed proxy files live beside it in `managed-proxy/`. When moving an existing installation, preserve the leases and recreate the managed proxy with its new bind mount before resuming work. Start reserves ports before launch and hands them to the service processes. Reservations become stale when the worktree folder is gone or all its processes have exited.

Visor owns ticket/worktree associations, backend recovery and lifecycle stop timing. The CLI owns its processes and resources, including explicit recovery of the current workspace's managed services.

## Phone mode

A provider can serve one of its host clients to a phone on this network, through its `phone` hook; the generic provider has none, so it refuses `visor managed phone`. A visor that offers it lists the `phone` capability. `visor managed phone` starts a detached server for that `service` and returns `{service, port, urls}`. An existing phone server returns its current port and current network URLs.

Phone servers bind to `0.0.0.0` on a port in 3100-3199, using the same machine-wide reservations as app services. URLs use each non-internal IPv4 interface: `http://<address>:<port>`. They use the worktree's running managed API ports and leave its dev servers and env files unchanged. A phone server doesn't start the APIs it needs; the provider's error, like `Start api first.`, says which. Container worktrees fail with `ManagedError("Phone mode isn't available for dev container worktrees yet.")`.

Phone state is under `phone` in `managed.json`; detached logs use `managed-phone-<service>.log`. Status reports running phone servers separately from application `running` and `services` fields, omitting `phone` when none run. Stop and remove terminate both kinds of process group and release their ports. Restarting APIs with a different service set also stops phone servers.

## Named worktree URLs

`prepare` and `start` accept `host`, matching `^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$`. Invalid values raise `ManagedError`. Visor supplies a lowercased ticket key such as `proj-123`, or a branch slug.

The first host is saved in `managed-routing.json` in the worktree's Git directory. Later calls may omit or repeat it, but cannot change it. Stop and remove preserve it. Adding the first host to running container services requires stop/start to rebuild their environment and routes. The file also remembers the source repository name, even when prepare omits host.

A provider whose stack expects fixed proxy names declares them as `hosts`, a domain and a name for each service, and its container prepare/start then requires a supplied or saved host. Other modes without a host use `http://127.0.0.1:<port>` and start no proxy. With a host, endpoints return proxy origins while keeping service IDs and real host ports. Status returns the saved origins.

Container start and status always include `container: {project: string}`, the deterministic Compose project name, even with no host or running services. Other result shapes do not change.

With `hosts`, a service's origin is `http://<host>.<name>.<domain>.localhost`: with host `proj-123`, domain `example` and `api` named `api`, `http://proj-123.api.example.localhost`.

Without `hosts`, origins are `http://<host>.<service>.<repo>.localhost`. The repo label comes from the source folder's basename: lowercase, replace non-DNS characters with hyphens, truncate to 63 characters and trim edge hyphens. An empty label becomes `repo`.

### Shared proxy

Start with a host ensures one Docker container named `visor-managed-proxy` is running:

- Image `traefik:v3.7.15`, restart policy `unless-stopped`.
- Labels `com.docker.compose.project=visor` and `com.docker.compose.service=managed-proxy`, so Docker Desktop lists it in the **visor** group.
- Loopback binding `127.0.0.1:80:80` and its own `visor-managed-proxy` network. On Kiri it publishes `80:80` on every interface instead: Kiri's engine runs as the user, and macOS lets only root bind a port under 1024 to one address. On each stack network it joins, it also answers to `managed-proxy`, the name workspace containers forward port 80 to.
- The proxy was named `managed-proxy` before. A `managed-proxy` container on the `traefik` image whose dashboard router answers `traefik.localhost` at `api@internal` is removed, with its network, so the new one can bind port 80; the new proxy joins the stack networks it had joined. A `managed-proxy` that isn't Visor's is left alone.
- Missing resources are created, or a stopped proxy started, under a machine-wide lock. Concurrent worktree starts are supported.
- Managed stop/remove never stops or removes this proxy or shared network. Port conflicts name port 80 and suggest checking another Traefik container, web server or Docker binding with `lsof`.

The Docker provider uses `exposedByDefault=false`, a read-only Docker socket and no fixed provider network. The file provider watches the directory mounted from `$XDG_CONFIG_HOME/visor/managed-proxy`, defaulting to `~/.config/visor/managed-proxy`. Every visor must use the same config home to share routes and the lock.

The dashboard at `http://proxy.visor.localhost/dashboard/` routes to `api@internal` on port 80. Worktree hosts always have three labels before `.localhost`, so none can take it. Route checks ask its `/api/rawdata`, and ask `traefik.localhost` when that answers 404, for a proxy from before the rename that a start hasn't replaced yet. While the proxy answers, the browser pane's start page links the dashboard and every routed name whose server answers, read from `/api/rawdata`; a name that answers 502, 503 or 504 is left out. TLS is not configured.

### Workspace routes

Host processes get an atomic `.yaml` file per workspace, using JSON-compatible YAML and routing to `http://host.docker.internal:<port>`. Host clients bind on all interfaces so Docker Desktop can reach them.

Each container stack has its own Compose network. The proxy joins after startup and leaves before removal. Generated services use Docker labels with Host rules and internal ports; repository Compose devcontainers use file-provider routes to their workspace container. Only requested apps and dependencies receive routes.

The generic provider recreates its generic container when generated configuration changes, retaining dependency/cache volumes. Stop/remove deletes file routes or stops labelled containers.

### Provider URL environment

A provider's launches set the environment its apps read their named origins from, so browser and server calls, CORS and redirects use the proxy names, while `*_PORT` values stay the real listening ports, using internal ports in containers. A workspace container that declares `hosts` maps its app names to `127.0.0.1` and forwards port 80 to the proxy, so callers inside it use the browser's names.

## Container mode

`prepare` accepts `mode: "container"`; omission means host for new worktrees. `start` may assert the saved mode but cannot change it. Saved container mode selects later operations, even after stop or removal.

Preparation skips host installation. It copies requested setup files and files required by the plan, such as a repository's `.devcontainer/.env.docker`. Start from a fresh worktree without host `node_modules`.

### Prerequisites

- Docker Desktop and Compose. The generic provider also needs host Node 20 or newer.
- The pinned `@devcontainers/cli` dependency beside Visor's CLI installation. It is never downloaded with `npx` or selected globally. Keep Visor's checkout and installed dependencies alongside compiled binaries; desktop staging copies the dependency into the app's `node_modules`.
- `bash`, `setsid` and `base64` in the workspace image for [command supervision](#cancellation-and-command-supervision).

### Provider plans and ownership

A provider can generate its own per-worktree Compose plan (`ContainerPlan` in `packages/cli-shared/src/managed/provider.ts`) rather than using the repository's singleton names and fixed ports. A plan's `check` names what it relies on in the repository that's missing or changed; prepare runs it on the source and new worktree before Docker, and `visor managed doctor` runs it on demand. A plan can `restore` the owner's database into its stack before `initialize`, `refresh` state that doesn't survive a restart after every start, like an emulator's users, and return `notes` for agents, like how its test users sign in.

Each worktree is its own Compose project, `visor-devcontainer-<host>`, or `visor-devcontainer-<hash>` without a host, saved in `managed-container.json`. They can't share one project, since a project's `down` removes all its containers; the shared prefix lists them together in Docker Desktop. A saved `pi-` project from before the rename is kept while Docker has containers or volumes under it, and replaced with the new name, which is saved, once it has neither. Every container carries `pi.workspace=<canonical worktree path>`. Prepare, start, stop, remove and exec refuse projects with foreign or unlabelled containers. A shared project lock serializes preparation and mutations across worktrees.

Docker assigns application ports on `127.0.0.1`; omit `portRange`. Internal socket checks establish readiness. Repeating the same running service set is idempotent; changing it requires stop first.

### Repositories through the generic provider

The generic provider uses the official Dev Containers CLI pinned to `0.90.0`. It selects `.devcontainer/devcontainer.json`, then `.devcontainer.json`. Only Compose-based configurations are supported.

Each container gets `pi.workspace=<canonical worktree path>` and a deterministic `COMPOSE_PROJECT_NAME`, with the ownership checks and project lock above. A generated Compose override labels all services without changing source files. A nonempty `initializeCommand` is refused because the Dev Containers CLI runs it on the host even with `--skip-post-create`. Port conflicts return a fixed-host-port error.

Without a config, the generic provider writes `devcontainer.json` and `managed-compose.json` in the worktree's Git directory, not its source tree. The fallback uses:

- `mcr.microsoft.com/devcontainers/typescript-node:24-bookworm`, pinned by multi-platform manifest digest.
- Worktree mount `/workspace`, persistent Linux dependencies and package caches.
- Internal port 3000 published to a Docker-assigned loopback port.

### Generic provider installation and app startup

Installation selects Bun, pnpm, Yarn or npm by lockfile. Bun is installed at 1.3.3 when absent; pnpm and Yarn use Corepack. Locked installs are frozen, using `npm ci` for npm. Without a lockfile, `package.json` triggers `npm install`. Without `package.json`, the generic provider skips installation but supports `managed exec`.

The generic provider keeps the `astro-site` service ID. Container services run the repository's `dev` script with `PORT`, `HOST=0.0.0.0`, `--host 0.0.0.0` and `--port`; the script must accept those flags. Host Astro keeps its existing launch command and binds on all interfaces only for named proxy URLs.

The generic provider finds endpoints with `docker port`. For existing configs it selects published internal TCP port 3000, otherwise the first IPv4 port published on loopback or all interfaces. It launches the dev script on that internal port and retains repository host bindings. Configs must publish a Docker port; editor-only `forwardPorts` is insufficient. Services and agent commands use `devcontainer exec`; readiness waits for the internal app socket.

Image builds and features use the official CLI. Automatic create/start/attach hooks are skipped because they can prompt for owner authentication. The managed lockfile install runs separately. Configs that depend on hooks need noninteractive setup first.

### Credentials

A cold install receives registry credentials over stdin for that command only:

- An install runs the repository's own scripts, which can read whatever it is given, so it gets only the logins for registries the repository's own `.npmrc` or `.yarnrc.yml` names.
- `gh auth token` supplies `NODE_AUTH_TOKEN` only when one of those registries is GitHub Packages.
- `//host/:_authToken` lines from `~/.npmrc` supply the named registries, such as Font Awesome Pro. GitHub Packages credentials from `gh` are added when `~/.npmrc` has none.
- The temporary npmrc lives in memory at `/dev/shm/managed-npmrc` and is removed when installation exits, fails or is cancelled.

Credentials never enter argv, Docker's environment, images, generated config or saved state. Public installs proceed without them. When an infrastructure or install command fails, its output is written to `managed-container.log` in the worktree's git directory and the error carries the last 40 lines. Both drop the registry logins the install was given, secret-named environment values and anything shaped like a token or a credential assignment.

### Cancellation and command supervision

An in-container Bash supervisor runs installs and agent commands. The CLI sends a heartbeat on stdin every 500 ms, separate from finite command input. SIGINT, SIGTERM, stdin disconnect, a two-second heartbeat timeout or loss of the CLI parent triggers TERM to the command process group, then KILL after 500 ms. This also handles Visor killing the host process group with SIGKILL.

Normal command exit codes are preserved. Children that deliberately leave the process group are outside the supervisor's scope.

### Stop, remove and exec

| Operation                      | Container behavior                                                                                                                                                                                                                            |
| ------------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `stop {workspace}`             | Stops containers; `stopped` counts recorded apps. Keeps containers, network, volumes and successful initialization. Next start skips install, migration and seed. Prepared infrastructure with no apps still stops, returning `{stopped: 0}`. |
| `remove {workspace}`           | Runs `compose down --volumes --remove-orphans`, retaining Compose external resources. Returns `{removed: true}`.                                                                                                                              |
| `exec {workspace, argv, cwd?}` | Needs a running workspace container, including one started by prepare. A host worktree runs the command in its checkout instead. Streams output and returns the child exit code.                                                              |

Exec passes arguments literally, without a TTY. `argv` must be a nonempty string array, with a nonempty executable and no NUL bytes. `cwd` defaults to the worktree root and must be relative, without NUL bytes or escape through `..`. A generated plan maps it under `/workspace`; the generic provider uses the configuration's container workspace folder. Protocol errors and unavailable containers return one stderr line and exit 2.

State and generated configuration live in the worktree's Git directory: `managed-container.json`, `managed-compose.json` and the generic provider's fallback `devcontainer.json`. Stop/remove preserve the worktree and mode marker. Remove before deleting the worktree so cleanup metadata stays available. Cleanup failures retain state for retry; initialization and launch failures try to stop owned resources while preserving volumes.

### Limits and validation status

Git and owner Jira/GitHub authentication stay on the host. Worktree Git metadata may point outside the container mount. Copied env files may contain external integration settings. Containers are development environments, not network sandboxes; no repository source files are changed.

Forced cancellation was checked with a throwaway Docker stack, including host process-group SIGKILL and interrupted-install credential cleanup. Fake-runner tests do not validate live Docker or image pulls. See [Visor's routing and runtime limits](dev-containers.md).

## Source and builds

The authoritative [shared schemas](../../packages/shared/src/managed-protocol.ts) are `ManagedRequests`, `ManagedResults` and `ManagedReplySchema`, with the service, endpoint and phone shapes they carry in [`managed-services.ts`](../../packages/shared/src/managed-services.ts). Types derive from `z.infer`; Visor and the CLI parser validate requests and results with them.

Shared implementation lives in `packages/cli-shared/src/managed/{workspaces,containers,proxy}`. visor supplies each provider's catalog and launcher: `packages/cli-shared/src/managed/generic-provider.ts` for Astro and other repositories. A visor of your own supplies its own providers, and the claims that pick them, in its entry.

`bun run cli:build` compiles visor with the React Compiler and zero-warning preflight. Any compiler diagnostic fails the build. `bun run build` includes it; desktop releases build theirs from the same sources. Visor uses its checkout's `apps/cli/dist/visor` or the bundled copy, never PATH. `bun run cli:install` changes only the terminal symlink when the owner runs it; it refuses to overwrite another installation.
