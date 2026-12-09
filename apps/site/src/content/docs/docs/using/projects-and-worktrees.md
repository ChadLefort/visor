---
title: Projects and worktrees
description: Add repositories from anywhere as projects, and choose whether work happens in the directory or its own worktree.
---

![The Projects page, with one project, its New chat button and Add a project](../../../../assets/screenshots/projects.webp)

## Add a project

A project is a Git repository registered with Visor. Chats, Jira tickets, and local tasks only work inside registered projects.

1. Open **Projects** in the sidebar rail or **Settings, Projects**.
2. Click **Add a project**, then **Choose a repository**.
3. Pick a directory in the Mac app dialog, or type a path like `~/homelab` with home-directory suggestions, then press Enter.

Visor rejects missing paths and non-Git directories. New projects work right away without restarting.

Projects follow chat-directory path rules and save by real path, rejecting symlinks to restricted locations. Visor refuses your home directory, hidden directories, `~/Library`, system directories like `/etc`, its own data directory, and any parent holding it like `~/.config`.

Visor validates projects and worktree directories on startup without deleting legacy entries, since deleting a project deletes its chats. Rejected projects move under **Not used** in **Settings, Projects** with a reason and Remove button, blocked from chats, tickets, Board tasks, crons, and Code. Rejected custom worktree directories fall back to the default location beside the project.

### Add repositories from a directory

Choose **Add a project**, then **Add repositories from a directory** to scan direct child Git repos, such as `~/development`. Visor checks every eligible repo not yet added, skipping worktrees, hidden directories, and restricted paths.

Each batch adds up to 200 projects; repeat for more. Visor does not watch that directory afterward, so repos cloned later must be added manually.

## Project order

Drag a project's name in the sidebar onto another project to put it in that project's place, or focus the name and press Alt+Up or Alt+Down (Settings, Keyboard can change them). The project's menu has **Move up** and **Move down** too. Visor keeps the order, so the sidebar and the iPhone's Chats tab show the same one.

Pinned projects always come first, so you move a pinned project among the pinned ones and the rest among the rest. A project you add later goes after the ones you moved. Each linked Visor keeps its own projects' order, and directories that aren't projects follow your projects.

## Project appearance

Open **Edit project** from a project's menu to set its display name, theme bar color, icon, and **Worktree directory**.

Visor defaults to the repository's favicon, preferring the root over nested directories, and falls back to the directory icon if missing, unsafe, oversized, or SVG-only. You can pick Directory, Code, Globe, Terminal, or Book instead.

On the iPhone, the Chats tab follows the sidebar: Needs you first, then chats with no project, then each project in the sidebar's order with its icon, colour and chat count. A project with no chats still shows, and its **+** starts a new chat in it, in the directory or a worktree. Tap any section, Needs you and Snoozed included, to fold it; the phone remembers. A coloured project tints its chats, and holding its name opens a sheet to change its name, colour and icon. Hold its name and drag instead to drop it on another project, where it takes that project's place. VoiceOver offers **Move up** and **Move down** as actions on the project's name. Another Visor's section shows only when it has chats or can't be reached. It carries that Visor's badge, and its **+** opens a new chat with `@name` already typed, so sending it starts the chat on that Visor.

Appearance stays local to this instance. Renaming never renames the directory on disk or changes Git identity, chats, or pins.

### A project's workflow

**Workflow** in **Edit project** picks the project's [workflow](/docs/settings/settings/#workflows), defaulting to **Default**. It applies when:

- A todo starts a local task in the project.
- A chat in the project [splits its work](/docs/using/orchestration/).
- A split run works in the project without naming another workflow.

Jira tickets use their key's workflow from [Settings, Jira](/docs/connect/jira/#intake), and plain chats have no workflow until they take on stages. Active work keeps its starting workflow; deleting a workflow falls back to Default.

## Work in the directory or a worktree

The composer's **Where** chip picks where a project chat runs:

- **In the directory.** Edits your checkout directly.
- **New worktree.** Creates an isolated Git worktree so your checkout and uncommitted edits stay untouched.
- **Existing worktree.** Resumes that worktree, linked to its branch's ticket and open pull request; see [starting a chat where it works](/docs/using/conversations/#start-a-chat-where-it-works).

The iPhone's new chat offers the same choices from its **Where** chip, though picking an existing worktree there links only its ticket.

Jira tickets and local tasks always use a worktree. Visor prepares it at the first mutating stage, Reproduce or Implement by default, installs dependencies, and starts dev servers on separate ports so several items can run at once.

Projectless local tasks run read-only outside projects and end after their first stage, Research by default.

## Where worktrees go

By default, worktrees live beside the project in `<project>.worktrees/<branch>`, matching the `visor` CLI, such as `~/development/site.worktrees/PROJ-123-fix-login`. Collisions append `-2`, `-3`, and so on.

Set **Worktree directory** in **Edit project** to store them elsewhere. It follows the same path rules and does not need to exist yet. Existing worktrees stay where they are.

Two items cannot share a branch's worktree. If another conversation already holds that branch, preparation stops and names the conflicting conversation and branch.

Worktrees can run on your host or in a container; see [dev containers](/docs/using/dev-containers/).

## Remove work and clean up

**Remove** removes a ticket, task, or chat from the list and stops its services while leaving files, worktrees, and branches on disk. If stopping services fails, Remove reports what may still be running and retrying removes the item anyway.

[Chat cleanup](/docs/settings/settings/#chat-cleanup) skips tickets, local tasks, and any chat whose worktree has uncommitted changes.
