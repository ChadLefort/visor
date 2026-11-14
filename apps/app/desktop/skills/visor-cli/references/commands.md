# Commands

`visor` keeps its config and history in `~/.config/visor/personal/`.

## Manage prepared workspace services

After `prepare_workspace`, recover this workspace's services without asking again. Use the CLI path from its report in place of `visor` below, quoted for the shell, and this task's absolute worktree path. Each command reads one JSON object on stdin and prints one line: `{"ok":true,"result":...}` or `{"ok":false,"error":"..."}`.

```bash
# Recorded services, their ports and URLs, and any phone servers.
printf '%s\n' '{"workspace":"/absolute/worktree"}' | visor managed status

# Restart one service, keeping its port and URLs (host only).
printf '%s\n' '{"workspace":"/absolute/worktree","services":["astro-site"]}' | visor managed restart

# Restart every recorded service (host only).
printf '%s\n' '{"workspace":"/absolute/worktree"}' | visor managed restart

# Start a service set; dependencies are added. It replaces the running set, so list everything still needed.
printf '%s\n' '{"workspace":"/absolute/worktree","services":["astro-site"]}' | visor managed start

# Stop every managed service and phone server in this workspace.
printf '%s\n' '{"workspace":"/absolute/worktree"}' | visor managed stop

# Check that the repository still fits the dev container plan. Not a health check.
printf '%s\n' '{"sourceRepo":"/absolute/source-repo"}' | visor managed doctor
```

- Use full service IDs from `list_services`, not other names for them. The built-in provider for any repository has one, `astro-site`; a `visor` build with its own provider lists more.
- `restart` takes only recorded IDs, and an empty `services` array is invalid. A selected restart leaves dependencies and phone servers alone. It refuses a port another process took rather than killing it, and never restarts the shared `managed-proxy`.
- Prefer restart over stop and start: stop drops the records and start may assign new ports.
- In a dev container workspace, `restart` isn't supported. Run `managed stop`, then `managed start`, each in a bash call of its own so Visor runs them on the host. Container ports come from Docker; don't pass `portRange`.
- Logs are `managed-<service>.log` in `git rev-parse --absolute-git-dir`. Report conflicts or routing failures rather than changing other workspaces.
- Don't call `managed prepare`, `managed remove` or `managed exec` yourself. Visor calls them.

## Non-interactive commands

```bash
visor status                  # dev servers, setup files, env files and tool checks
visor status 3000-4000        # only ports in that range
visor ports                   # dev servers and their ports
visor ports 3000-4000
visor timeline                # the last 20 commands with duration and exit code
visor completions             # print the zsh completion script
visor --version
visor --help
visor <command> --help
```

These change state; run them only when the owner asks:

```bash
visor kill 3000               # kill the dev server on one port
visor kill all                # kill every dev server visor can see
visor fresh                   # delete node_modules and build output, reset Nx if used, reinstall
```

## Interactive views

These open a terminal UI or `$EDITOR` and hang an agent's shell. Never run them:

- `visor` and `visor menu`
- `visor config`
- `visor usage` and `visor upgrade`
- `visor gh` and `visor gh <number>`
- `visor kill` without a port
- `visor wt create` and `visor wt remove` without arguments (with arguments they're still human-only; see [worktrees.md](worktrees.md))

| Instead of   | Use                                                                                   |
| ------------ | ------------------------------------------------------------------------------------- |
| `visor`      | The command you need, directly                                                        |
| `visor kill` | `managed restart` or `managed stop` for this task's workspace; report other conflicts |
| `visor gh`   | The `gh` CLI                                                                          |

## Machine interfaces

Visor calls these with their own arguments and JSON output. Agents don't need them, except `managed` as above.

- `visor managed <command>`: prepares worktrees and runs dev servers.
- `visor capabilities`: what this build offers Visor, as one line of JSON.
- `visor durable <command>`: runs the installed Visor app's backend CLI (`visor durable --help`). It controls the Visor backend; don't stop or restart it.
- `visor --ai-usage-json`: read-only provider usage as JSON.
