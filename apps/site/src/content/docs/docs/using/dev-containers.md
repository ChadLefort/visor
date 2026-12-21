---
title: Dev containers
description: Run a ticket's or chat's worktree in a dev container instead of on your computer.
---

Worktrees run on your computer by default, in an experimental dev container, or in a [devvm](https://devvm.dev) VM. Dev containers require Docker on the machine owning the conversation, and VMs require devvm.

## Choose Host or Dev container

Pick **Host / Dev container** on a Jira ticket's Start screen, or in chat details before preparing a worktree. Agents cannot set this.

Once prepared, the choice locks read-only in details. If preparation fails, Visor releases the worktree so you can switch and retry.

Repos with `.devcontainer/devcontainer.json` or `.devcontainer.json` use that config; otherwise Visor uses a generic Node 24 container.

## Find services

Header links show running services beside Jira and PRs, with full URLs and Compose project name in details. Clicking the **Dev container** chip copies the project name.

Every worktree gets a `.localhost` name the first time you create it or start something in it. Your repository's own checkout is `main`. Other worktrees take the Jira key their branch starts with, else the branch name, with `-2` added if another worktree already has it. Services answer at `http://<name>.<service>.<repository>.localhost`, and `visor` builds with fixed names use their own. While Docker isn't running, services use their ports and the start says so. A name a terminal run already serves stays with that run.

In Docker Desktop, each worktree runs as Compose project `visor-devcontainer-<repository>-<name>`. The shared `.localhost` proxy is `visor-managed-proxy` in the **visor** group at `http://proxy.visor.localhost/dashboard/`. Visor starts it with the first service that needs it. Run `visor proxy`, or open **Worktrees > .localhost proxy** (`Space w p`), to see whether it runs and each worktree's name and services, and whether managed services, a terminal run or nothing serves each one. From there you can start, stop or restart the proxy, open its dashboard or a service, start or stop a worktree's services or one service of a host worktree, and remove routes nothing serves any more. `visor proxy status` prints the same state without the terminal UI, and `visor proxy start` or `visor proxy stop` manage the proxy directly.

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

## VMs

Pick **VM** as the runtime to run a worktree in a Linux VM instead. Choose **Its own VM**, which Visor makes for the worktree and deletes with it, or an existing VM whose folder holds the worktree. The VM mounts the worktree at the same path, installs its packages, and runs its dev servers. devvm forwards each server's port to the same port on your computer, so its `.localhost` names and ports work as on the host.

Agent commands run in the VM, and Git, `gh`, `jira` and `visor managed` stay on your computer, as with dev containers. Phone mode isn't available for VM worktrees yet.
