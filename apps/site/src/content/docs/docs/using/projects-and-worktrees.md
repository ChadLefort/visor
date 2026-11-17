---
title: Projects and worktrees
description: Add repositories from anywhere as projects, and choose whether work happens in the folder or its own worktree.
---

![The Projects page, with one project, its New chat button and Add a project](../../../../assets/screenshots/projects.webp)

## Add a project

A project is a Git repository you've added once, wherever it is on your computer. Chats, Jira tickets and Board tasks work in your projects, and nothing else.

1. Open **Projects** in the sidebar rail, or **Settings, Projects**.
2. Choose **Add a project**, then **Choose a repository**.
3. In the Mac app, pick the repository's folder in the folder dialog. Elsewhere, type its path, like `~/homelab`. Visor suggests folders in your home folder as you type. Press Enter to add it.

If the folder isn't a Git repository, Visor refuses it with "~/notes isn't a Git repository." A path that isn't there says it doesn't exist. Changes apply to new tasks right away, with no restart.

A project follows the same rules as a chat's folder, so no task works where settings, secrets or Visor's own data live. Visor refuses your home folder, a hidden folder or `~/Library`, a system folder like `/etc`, Visor's own data folder and any folder that holds it, such as a dotfiles repository at `~/.config`. Visor refuses a link to one of those too, and keeps a project by its real path.

Visor doesn't remove a project added before these rules, like a Jira repository in a hidden folder, because removing a project removes its chats. Each start, Visor checks your projects and their worktree folders against the rules. One it refuses stays listed in **Settings, Projects** under **Not used**, with the reason and a remove button. No chat, ticket, Board task, cron or the Code view works in it until you remove it. If Visor refuses a project's own worktree folder, it ignores it and puts that project's worktrees beside the project instead. The project's row says why.

### Add repositories from a folder

If your repositories sit together, like in `~/development`, choose **Add a project**, then **Add repositories from a folder** and pick or type that folder. Visor lists every Git repository directly inside it that isn't a project yet, all checked. Uncheck any you don't want, then choose **Add 3 projects**. Worktrees, hidden folders and folders a project can't be aren't offered. One add takes up to 200 projects. In a folder with more, the first 200 are checked, and Visor offers the rest when you add from the folder again.

Nothing stays tied to that folder afterwards. A repository you clone there later isn't added on its own. Add it the same way. When every repository there is already a project, Visor says so.

### From a Projects folder

Before projects could come from anywhere, Visor found repositories in one **Projects folder**. On the first start after updating, every repository directly inside it becomes a project, worktree checkouts there included, along with the ones Jira keys start in. Visor leaves out a folder the rules above refuse, and a Jira key linked only to that folder waits until you link another in **Settings, Jira**. After that Visor forgets the Projects folder, so a project you remove stays removed.

## Project appearance

Choose **Edit project** from the project's ellipsis or context menu. The page has a display name, bar color and icon, labelled color swatches, a sidebar preview, Save and Cancel. The folder path stays in an expandable detail.

Colors use the theme palette. The automatic icon is the project's own favicon when Visor finds one in the repository, preferring the root over nested app and package folders. Missing, unsafe, oversized or SVG-only icons fall back to the folder icon. You can choose Folder, Code, Globe, Terminal or Book instead.

The page also has a **Worktree folder**, where this project's worktrees go instead of beside it. Leave it empty to keep them beside the project.

Appearance stays on this instance and follows the project in sidebar rows, cards, project headers, new chats and search results. A new display name never renames the repository folder or changes its Git identity, chats or pins.

### A project's workflow

**Workflow** on the Edit project page picks the [workflow](/docs/settings/settings/#workflows) work in the project follows. It's **Default** until you pick another. The project's workflow applies when:

- A Board task in the project starts, including a chat you put on the Board.
- A chat in the project [splits its work](/docs/using/orchestration/).
- A run of a split works in the project, unless its line names a workflow.

Jira tickets follow their key's workflow instead, set in [Settings, Jira](/docs/connect/jira/#intake). A chat follows no workflow until it takes on stages. Work keeps the workflow it started with when you change the project's. If the project's workflow is removed, its work follows Default.

## Work in the folder or a worktree

A new chat in a project asks "What are we working on in my-app?", with the project's icon and path below. The **Where** chip at the top of the composer chooses where it works:

- **In the folder** edits your checkout directly, like running an agent in your terminal there.
- **New worktree** gives the chat its own Git worktree, so your checkout and its uncommitted changes stay as they are.
- An existing worktree of the project picks up where it left off, linked to the ticket its branch names and its open pull request. See [starting a chat where it works](/docs/using/conversations/#start-a-chat-where-it-works).

Jira tickets and Board tasks always work in a worktree. The agent prepares it at the first stage that can change files, Reproduce or Implement by default, installs dependencies and starts the dev servers the task needs. Several items can run at once, each with its own worktree and ports.

A Board task without a project works read-only, outside your projects, and ends with its first stage's report, Research by default.

## Where worktrees go

Each project's worktrees go in a folder beside it, named for the project, as the `visor` CLI puts them. For `~/development/site` that's `~/development/site.worktrees`, and each worktree in it is named for its branch, like `~/development/site.worktrees/PROJ-123-fix-login`. If that name is taken by another repository or branch, Visor adds `-2`, `-3` and so on.

A project can keep its worktrees somewhere else. Set its own **Worktree folder** under **Edit project**. That folder follows the project rules above, so it can't be a hidden folder, your home folder or Visor's own data. It needn't exist yet.

A worktree made before each project had a folder of its own stays where it is and keeps working.

Two items can't share a branch's worktree. If another conversation already has it, preparing stops and names that conversation and the branch: "<conversation> already has <branch> checked out in its worktree. Pick another branch, or remove <conversation> first."

A worktree can run on your computer or in a container. See [dev containers](/docs/using/dev-containers/).

![The Board, with Backlog, Ready, In progress, Review and Blocked columns and two tickets in Review waiting for approval](../../../../assets/screenshots/board.webp)

## The Board

The Board holds local tasks in columns: Backlog, Ready, In progress, Review, Blocked and Done. A task sits in Backlog or Ready until you start it. Once it runs, its column follows the agent: In progress while it works, Review while it waits for your approval or answer, Blocked when it's stopped or blocked, and Done when it completes. Moving or reprioritizing cards never starts agent work.

An [archived](/docs/using/sidebar-and-needs-you/#archive) ticket leaves the columns. **Archived** under them counts those tickets. Open it to list them 50 at a time, with **Show more** for the rest, and open or unarchive one from there.

## Remove work and clean up

**Remove** takes a ticket, task or chat off the list and stops its services. Files, worktrees and branches stay on disk. If its services won't stop, Remove says what may still be running and how to stop it, and trying again removes it anyway.

[Chat cleanup](/docs/settings/settings/#chat-cleanup) never removes a chat whose worktree has uncommitted changes, or any ticket or Board task.
