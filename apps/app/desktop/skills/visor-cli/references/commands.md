# visor commands

`visor` keeps its config and history in `~/.config/visor/default/`.

## Managed commands

A failure prints `{"ok":false,"error":"..."}` and exits 1. Every path must be absolute.

| Command    | Input                               | Result                                    |
| ---------- | ----------------------------------- | ----------------------------------------- |
| `status`   | `{workspace}`                       | `{running, services, phone?, container?}` |
| `restart`  | `{workspace, services?}`            | `{services}`, only the restarted ones     |
| `start`    | `{workspace, services, portRange?}` | `{services, container?, notes?}`          |
| `stop`     | `{workspace, services?}`            | `{stopped}`, how many it stopped          |
| `services` | `{sourceRepo}`                      | `[{id, kind, dependencies, setupFiles}]`  |
| `provider` | `{sourceRepo}`                      | `{id, generic}`                           |
| `doctor`   | `{sourceRepo}`                      | `{ok, problems}`                          |

Each entry in a result's `services` is `{service, port, origin}`. Open `origin`, which can be a named proxy URL. `port` is always the real listening port.

### Restart

- An empty `services` array is invalid. Omit the field to restart every recorded service.
- Restart takes only IDs already recorded in this workspace. To add a service, run start with the whole set.
- It restarts only the services you name. Their dependencies and any phone servers keep running.
- If another process still holds a service's port two seconds after the stop, restart fails and leaves that process alone. Report it.
- It never restarts the shared `visor-managed-proxy`.

### Start and stop

- Start adds each service's dependencies and replaces the running set, so list every service you still need.
- When the running set already matches, start returns its endpoints and changes nothing.
- Otherwise start keeps the services that still run and are still in the set, stops the others, and starts the missing ones on free ports, 3000-3999 unless you pass `portRange` as `{min, max}`. A kept service that depends on one starting again restarts with it. It waits up to three minutes for each port to listen. If a service exits first, start stops what it started and returns the end of its log.
- The first start names the worktree, and origins are its `.localhost` names. While Docker isn't running, host services use their ports and `notes` says why.
- In a dev container workspace, Docker assigns the ports. Don't pass `portRange`.
- Stop ends every managed service and phone server in the workspace and drops their records. In a host workspace, `services` stops only those.

### Read-only checks

- `services` lists the service IDs a repository can run, the ones `prepare_workspace` names. The generic provider has one, `astro-site`. A `visor` build with its own provider can list more.
- `provider` names the provider that manages a repository.
- `doctor` checks that the repository still fits its dev container plan. It is not a health check.

### Logs and state

These live in the directory that `git rev-parse --absolute-git-dir` prints:

- `managed-<service>.log` for each service
- `managed-container.log` for install and container failures in a dev container workspace
- `managed.json`, the recorded services, which only `visor` writes

Visor calls `managed prepare`, `remove`, `exec` and `phone` itself. Don't run them.

## Other commands

Besides `visor status` and `visor ports`, these only read:

```bash
visor timeline                # the last 20 commands with duration and exit code
visor capabilities            # what this build offers Visor, as one line of JSON
visor licenses                # licenses of the third-party code visor carries
visor proxy status            # the shared .localhost proxy's state, dashboard and routed hosts (--json)
visor skill status            # bundled skill status in ~/.agents/skills (--project, --dir, --json)
visor skill show <name>       # print a bundled skill's SKILL.md (or a relative file, or --files)
visor completions             # the zsh completion script
visor --version
```

These change state. Run them only when the owner asks:

```bash
visor kill 3000               # kill the dev server on one port
visor kill all                # kill every dev server visor can see
visor fresh                   # delete node_modules and build output, reset Nx if used, reinstall
visor proxy start             # create and start the shared .localhost proxy
visor proxy stop              # stop it; every worktree loses its .localhost names until it starts
visor skill setup [names...]  # install or update bundled skills in .agents/skills (--dry-run, --force)
visor skill remove [names...] # remove Visor-installed skills from .agents/skills (--dry-run, --force)
```

Visor reads provider usage through `visor --ai-usage-json`, and `visor durable <command>` runs the installed app's backend CLI. Agents need neither.
