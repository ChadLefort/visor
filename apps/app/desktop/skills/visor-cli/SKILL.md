---
name: visor-cli
description: "Use the `visor` CLI that ships with Visor to check, start, restart or stop a prepared workspace's dev servers, find their ports and URLs, and see which `visor` commands agents must not run or Visor refuses. Not for implementation patterns or test design."
---

# The visor CLI

`visor` is Visor's command-line tool. Visor runs it to prepare each task's worktree and dev servers. `visor --help` lists the commands in your build, and `visor <command> --help` explains one.

If the workflow or the owner names an add-on skill for this one, read it too and follow its rules on top of these.

## Manage this workspace's dev servers

After `prepare_workspace`, you may check, stop and restart this workspace's managed services without asking. To start services, call `prepare_workspace` again with the same branch and every service you need. Visor then lists them for the owner and opens their URLs, which it can't do for services you start with `visor`. Don't call it for anything else, since it can restart services and change their ports.

If the report says Visor manages no dev servers for the repository, none of this applies. Start the project's own dev script in the background on a free port, and stop it when you're done.

In a prepared workspace, run the CLI path from the `prepare_workspace` report wherever this skill says `visor`. Quote it for the shell, and don't use a `visor` found on PATH. Each `managed` command reads one JSON object on stdin and prints one JSON line, `{"ok":true,"result":...}` or `{"ok":false,"error":"..."}`.

```bash
# Services, ports and URLs
printf '%s\n' '{"workspace":"/absolute/worktree"}' | visor managed status

# Restart one service and keep its port and URLs. Omit "services" to restart them all.
printf '%s\n' '{"workspace":"/absolute/worktree","services":["astro-site"]}' | visor managed restart

# Stop every service
printf '%s\n' '{"workspace":"/absolute/worktree"}' | visor managed stop
```

- Use the full service IDs that `visor managed services` lists.
- Restart a service after you change its API source, migrations or env files. Dev servers may not reload them.
- Prefer restart. Stop drops the recorded ports, so the next start can change the URLs.
- A failing service logs to `managed-<service>.log` in the directory that `git rev-parse --absolute-git-dir` prints.
- Touch only this workspace's services. Leave other workspaces, the shared `visor-managed-proxy` and the managed env files alone.

In a VM workspace, give each managed command its own shell call, with only `printf`, `echo` or `cd` beside it. Visor runs that call on the host. In a code mode script, keep each managed command in a shell call of its own too.

[commands.md](references/commands.md) has every managed command's fields and limits, and the other non-interactive commands.

## Find dev servers and ports

Use the URLs from `managed status`, not a framework's default port. To see every dev server on the machine:

```bash
visor ports              # dev servers and their ports
visor ports 3000-3999    # only ports in that range
visor status             # dev servers, setup files, env files and tool checks
```

A range is always `MIN-MAX`, so `visor ports 3000` is an error. In a VM workspace these commands would run inside the VM, so use `managed status` there.

## Commands agents must not run

- Interactive views open a terminal UI or an editor and hang your shell. Never run bare `visor`, `visor menu`, `visor chat`, `visor config`, `visor usage`, `visor upgrade`, `visor gh` with or without a number, `visor proxy` without a subcommand, or `visor kill` without a port. Use the `gh` CLI for GitHub.
- Never run `visor wt create` or `visor wt remove`. In Visor, `prepare_workspace` sets up your worktree. Elsewhere, ask the owner. [worktrees.md](references/worktrees.md) explains what they do.
- Don't run `visor kill all`, or `visor kill` on a port you didn't start. Report a port conflict instead.
- Run `visor fresh` only when the owner asks. It deletes `node_modules` and build output, resets Nx in an Nx repository and reinstalls.
- Leave `visor durable` alone. It controls Visor's own backend, which runs Visor's agents.
- Leave `managed prepare`, `remove`, `exec` and `phone` to Visor.

A command in this skill is not permission to change shared data, stop unrelated services or reset an environment. Confirm those and their target with the owner first.

## When Visor refuses a command

Visor checks a task's commands and tools before they run. You may see these refusals:

- "Agents never deploy. The owner deploys from the Deploy tab." Visor refuses `deploy` and `deploy-json` through any `visor`, even one run from source. Don't retry it another way. Tell the owner the change needs a deploy.
- In a VM workspace, Visor refuses a shell call that mixes a managed command with commands for the VM. Split the call so the managed command runs alone.
- "A sandboxed chat can't prepare a workspace or its services." A sandboxed chat gets no worktree or managed services. Ask the owner.
