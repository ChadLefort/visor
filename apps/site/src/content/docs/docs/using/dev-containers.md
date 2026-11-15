---
title: Dev containers
description: Run a ticket's or chat's worktree in a dev container instead of on your computer.
---

A worktree can run on your computer, the default, or in a dev container. Dev containers are experimental. They need Docker running on the machine that owns the conversation.

## Choose Host or Dev container

Start offers **Host / Dev container** for each Jira ticket or Board task. Chats offer the same choice in their details until a worktree is prepared. Agents can't choose it for you.

Once the worktree is prepared, its choice is fixed and shows read-only in details. If preparing fails, Visor doesn't claim a worktree, so you can change the choice before trying again.

A repository with `.devcontainer/devcontainer.json` or `.devcontainer.json` uses that configuration. Without one, Visor uses a generic Node 24 container.

## Find services

The header beside Jira and pull requests shows links to the running services, in a menu when there are several. A **Dev container** chip copies the container's Compose project name. Details list the full URLs and the project name.

In Docker Desktop, each worktree's stack is its own Compose project, `visor-devcontainer-<host>`. The shared proxy that serves the `.localhost` URLs is `visor-managed-proxy`, in the **visor** group, with its dashboard at `http://proxy.visor.localhost/dashboard/`.

**Open on phone** is only for host worktrees. For a running client there, it starts local network access and shows the URLs to open on a phone. Stopping the services or removing the workspace clears them.

## Stop and remove

- **Stop** ends Visor's current response and leaves the services running.
- Stopping the backend stops the containers and keeps their data, so they start again with it.
- **Remove** deletes the container stack and its data. The worktree and branch stay on disk.

## How commands run

Agent commands run inside the container, in the worktree, which is shared with your computer. Git, `gh`, `jira` and Visor's own `visor managed` commands stay on your computer, so they use your sign-ins and the repository's Git data. An agent runs those in a separate call from container commands, so `git status` and `bun test` are two calls, not `git status && bun test`. Visor refuses a script that mixes them and says why.

## Limits

- A container isn't a security sandbox. It shares the worktree, may run install scripts and can reach the network. The [workflow guard](/docs/using/agent-tools/#workflow-guard) still decides what each stage may do.
- Use paths relative to the worktree. Visor doesn't rewrite absolute paths from your computer inside the container.
- A worktree that already ran on the host can't switch to a container. Start a new worktree instead.
