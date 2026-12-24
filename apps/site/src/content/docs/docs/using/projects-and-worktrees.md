---
title: Projects and worktrees
description: Add repositories from anywhere as projects, and choose whether work happens in the directory or its own worktree.
---

![Work in the web app, with its projects in the sidebar and Add a project open on Choose a repository and Add repositories from a directory](../../../../assets/screenshots/projects.webp)

## Add a project

A project is a Git repository registered with Visor. Chats, Jira tickets, and local tasks only work inside registered projects.

1. Open **Work** in the sidebar rail or **Settings, Projects**.
2. Click **Add a project** (the folder button beside Projects in Work's sidebar), then **Choose a repository**.
3. Pick a directory in the Mac app's dialog, or type a path like `~/homelab`, then press Enter. The web app suggests directories as you type. The Mac app asks for a path only when it's connected to a Visor on another computer.

Visor rejects missing paths and non-Git directories. New projects work right away without restarting. The iPhone app can't add projects.

Projects follow chat-directory path rules and save by real path, rejecting symlinks to restricted locations. Visor refuses your home directory, hidden directories, `~/Library`, system directories like `/etc`, its own data directory, and any parent holding it like `~/.config`.

Visor validates projects and worktree directories on startup without deleting legacy entries, since deleting a project deletes its chats. Rejected projects are blocked from chats, tickets, Board tasks, crons, and Code. The web app lists them under **Not used** in **Settings, Projects** with a reason and a Remove button. The Mac and iPhone apps leave them out. Rejected custom worktree directories fall back to the default location beside the project.

### Add repositories from a directory

Choose **Add a project**, then **Add repositories from a directory** to scan direct child Git repos, such as `~/development`. Visor checks every eligible repo not yet added, skipping worktrees, hidden directories, and restricted paths.

Each batch adds up to 200 projects; repeat for more. Visor does not watch that directory afterward, so repos cloned later must be added manually.

## Projects in Work

Each project is a section in [Work](/docs/using/sidebar-and-needs-you/#chats-and-work) holding its tickets and chats in one list. A project with nothing in it still shows, so its **+** can start the first chat. To change the order of projects, or of the rows inside one, see [Arrange the sidebar](/docs/using/sidebar-and-needs-you/#arrange-the-sidebar).

## Project appearance

Open **Edit project** from a project's menu to set its display name, color, icon, [memory budget](/docs/using/memory/#which-conversations-read-what), and **Worktree directory**. The iPhone app has no **Worktree directory**.

Visor defaults to the repository's favicon, preferring the root over nested directories, and falls back to the directory icon if missing, unsafe, oversized, or SVG-only. You can pick Directory, Code, Globe, Terminal, or Book instead.

On the iPhone, each project is a section in the Work tab, in the same order as the sidebar, with its icon, colour and count. Its **+** starts a new chat in it, in the directory or a worktree. A coloured project tints its rows, and holding its name opens a sheet to change its name, colour and icon. Holding it and dragging moves the project instead ([arrange the sidebar](/docs/using/sidebar-and-needs-you/#on-the-iphone)).

Appearance stays local to this instance. Renaming never renames the directory on disk or changes Git identity, chats, or pins.

### A project's workflow

**Workflow** in the web app's **Edit project** picks the project's [workflow](/docs/settings/settings/#workflows), defaulting to **Default**. The Mac and iPhone apps follow it but can't change it. It applies when:

- A todo starts a local task in the project.
- A chat in the project [splits its work](/docs/using/orchestration/).
- A split run works in the project without naming another workflow.

Jira tickets use their key's workflow from [Settings, Jira](/docs/connect/jira/#intake), and plain chats have no workflow until they take on stages. Active work keeps its starting workflow; deleting a workflow falls back to Default.

### Where a project runs

**Runs in** in **Edit project** picks whether new chats in the project run in a [VM](/docs/using/vms/#run-a-project-in-a-vm) or on this computer, and the composer's **Runs in** changes it for one chat. Tickets and todos in a project with a VM get [a VM for their worktree](/docs/using/vms/#run-a-tickets-worktree-in-a-vm), or share the project's when its folder holds the worktree. The field appears once devvm is installed.

## Work in the directory or a worktree

A chip in the composer shows where a project chat runs, such as **In the directory**. Click it to choose:

- **In the directory.** Edits your checkout directly.
- **New worktree.** Creates an isolated Git worktree so your checkout and uncommitted edits stay untouched.
- **Existing worktrees.** Pick a branch to resume its worktree, linked to the branch's ticket and, in the web app, its open pull request; see [starting a chat where it works](/docs/using/conversations/#start-a-chat-where-it-works).

Jira tickets and local tasks always use a worktree. Visor prepares it at the first mutating stage, Reproduce or Implement by default, installs dependencies, and starts [the dev servers it manages](#open-a-worktrees-dev-servers) on separate ports so several items can run at once.

Projectless local tasks run read-only outside projects and end after their first stage, Research by default.

## Where worktrees go

By default, worktrees live beside the project in `<project>.worktrees/<branch>`, matching the `visor` CLI, such as `~/development/site.worktrees/PROJ-123-fix-login`. Collisions append `-2`, `-3`, and so on.

Set **Worktree directory** in **Edit project** to store them elsewhere. It follows the same path rules and does not need to exist yet. Existing worktrees stay where they are.

Two items cannot share a branch's worktree. If another conversation already holds that branch, preparation stops and names the conflicting conversation and branch.

An agent that prepares a branch already checked out in another worktree of the project, under any folder name, moves its conversation into that worktree, stopping the old worktree's dev servers. A worktree deleted outside Visor is made again the next time the agent prepares one. A conversation whose worktree runs in a VM can't move until you remove it.

Worktrees run on your computer, or in a [VM](/docs/using/vms/#run-a-tickets-worktree-in-a-vm) if you pick one.

## Open a worktree's dev servers

In the web app, a conversation's header links the dev servers that Visor runs in its worktree, and its details show their full URLs. In the Mac and iPhone apps, running ones are buttons at the end of the conversation that open in Visor's browser.

Visor runs the dev server of an Astro project, one with `astro` in its root `package.json`. A `visor` CLI built for your own repositories can add their servers. In any other project the agent starts the project's own dev script when its work needs one, and Visor doesn't list, name or stop that server.

Every worktree gets a `.localhost` name the first time you create it or start something in it. Your repository's own checkout is `main`. Other worktrees take the Jira key their branch starts with, else the branch name, with `-2` added if another worktree already has it. Services answer at `http://<name>.<service>.<repository>.localhost`, and `visor` builds with fixed names use their own. A name a terminal run already serves stays with that run.

The names need Docker, because the proxy behind them is a container called `visor-managed-proxy`. While Docker isn't running, services use their ports and the start says so. Visor starts the proxy with the first service that needs it, and its dashboard is at `http://proxy.visor.localhost/dashboard/`. With the Kiri engine, other devices on your network can open these dev servers and the dashboard until you run `visor proxy stop`.

Run `visor proxy`, or open **Local addresses** on the terminal's [Worktrees page](/docs/settings/cli/#worktrees), to turn the proxy on or off, restart it or remove names nothing serves any more. `visor proxy status` prints its state without the terminal UI, and `visor proxy start` or `visor proxy stop` manage it directly.

**Open on phone**, in the web app's header links and details and in the terminal chat, turns on local network access for a client and lists its URLs for your phone until the services stop or you remove the conversation. It works for worktrees on your computer, not for ones in a VM. On Linux, an Astro dev server with a `.localhost` name listens on your network without it, because the proxy's container can't reach it otherwise.

## Remove work and clean up

**Remove**, or **Delete local task** on a local task, takes a ticket, task, or chat off the list, stops its services and deletes its artifacts. Files, worktrees, and branches stay on disk, except for [a worktree with its own VM](/docs/using/vms/#get-the-work-back), which goes with its last chat. If stopping services fails, Remove reports what may still be running and retrying removes the item anyway.

[Chat cleanup](/docs/settings/settings/#chat-cleanup) skips tickets, local tasks, and any chat whose worktree has uncommitted changes.
