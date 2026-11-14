---
name: visor-cli
description: 'Run commands with the `visor` CLI that ships with Visor: managed workspace services, dev server status and ports, and the worktree and safety guards. Not for implementation patterns or test design.'
---

# The visor CLI

`visor` is Visor's command-line tool. Visor uses it to prepare worktrees and run dev servers for each task, and people use it in their own terminal for worktrees, pull requests, AI usage and dev servers. `visor --help` lists the commands of the build you have.

A project or team may keep an add-on skill with its own rules for this one, for example for a `visor` build with its own commands. When the workflow or the owner names one, read it too and follow its rules on top of these.

This skill is the source of truth for command syntax. Other skills link here instead of copying commands. Details are in [commands.md](references/commands.md) and [worktrees.md](references/worktrees.md) (humans only).

## Follow these guards

- **No interactive views.** These open a terminal UI or an editor and hang an agent's shell: bare `visor`, `visor menu`, `visor config`, `visor usage`, `visor upgrade`, `visor gh` (with or without a PR number), `visor kill` without a port, and `visor wt create` or `visor wt remove` without arguments.
- **No worktree lifecycle.** Never run `visor wt create` or `visor wt remove` in any form. In Visor, `prepare_workspace` sets up the worktree; otherwise ask the owner. [worktrees.md](references/worktrees.md) covers the human workflow.
- **No stray kills.** Don't run `visor kill all` or kill a port you didn't start. Report port conflicts instead.
- **No resets.** Run `visor fresh` only when the owner asks; it deletes `node_modules` and build output, resets Nx in an Nx repository, and reinstalls.

## Manage a prepared workspace's services

Call `prepare_workspace` once for setup, not to restart. Afterwards you may inspect, start, stop or restart that workspace's managed services without asking again. Use the CLI path from its report, which is checkout-built or bundled, never a `visor` found on PATH. Service IDs come from `list_services`.

- **Host workspace:** prefer `managed restart`, which keeps the recorded ports and URLs. After changing API source, migrations or env files, restart that service.
- **Dev container workspace:** `managed restart` isn't supported. Run `managed stop`, then `managed start`, each in a bash call of its own so Visor runs it on the host.
- Never kill arbitrary ports, restart the shared `managed-proxy`, rewrite managed env files or touch another workspace's services.

The JSON for each command is in [commands.md](references/commands.md#manage-prepared-workspace-services).

## Ask before anything shared

A command in this skill is not permission to deploy, change shared data, stop unrelated services or reset an environment. Confirm those and their target with the owner first. Routine checks, and managing this task's own managed services within the limits above, need no extra approval.
