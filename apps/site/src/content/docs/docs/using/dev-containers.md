---
title: Dev containers
description: Run a ticket's or chat's worktree in a dev container instead of on your computer.
---

Worktrees run on your computer by default, or in an experimental dev container. Dev containers require Docker on the machine owning the conversation.

## Choose Host or Dev container

Pick **Host / Dev container** on a Jira ticket's Start screen, or in chat details before preparing a worktree. Agents cannot set this.

Once prepared, the choice locks read-only in details. If preparation fails, Visor releases the worktree so you can switch and retry.

Repos with `.devcontainer/devcontainer.json` or `.devcontainer.json` use that config; otherwise Visor uses a generic Node 24 container.

## Find services

Header links show running services beside Jira and PRs, with full URLs and Compose project name in details. Clicking the **Dev container** chip copies the project name.

In Docker Desktop, each worktree runs as Compose project `visor-devcontainer-<host>`. The shared `.localhost` proxy is `visor-managed-proxy` in the **visor** group at `http://proxy.visor.localhost/dashboard/`. Visor starts it with the first worktree that needs it. Run `visor proxy`, or open **Worktrees > .localhost proxy** (`Space w p`), to see whether it runs, each worktree's hosts and whether its services run. From there you can start, stop or restart the proxy, open its dashboard or a host, stop or start a worktree's services, and remove routes no worktree of the repository uses. `visor proxy status` prints the same state without the terminal UI, and `visor proxy start` or `visor proxy stop` manage the proxy directly.

**Open on phone** works for host worktrees only, enabling local network access and listing phone URLs until services stop or the workspace is removed.

## Stop and remove

- **Stop** ends Visor's response and keeps services running.
- Stopping the backend stops containers while keeping their data for next start.
- **Remove** deletes the container stack and data, leaving the worktree and branch on disk.

## How commands run

Agent commands run inside the container against the shared worktree. Git, `gh`, `jira`, and `visor managed` stay on your computer for your sign-ins and Git data. Agents must split host and container calls instead of mixing them like `git status && bun test`; Visor rejects mixed scripts.

## Limits

- Containers are not security sandboxes. They share the worktree, may run install scripts, and reach the network. The [workflow guard](/docs/using/agent-tools/#workflow-guard) still governs each stage.
- Use worktree-relative paths; Visor does not rewrite host absolute paths inside the container.
- Host worktrees cannot switch to a container; start a new worktree instead.
