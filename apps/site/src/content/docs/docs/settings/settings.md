---
title: Settings
description: Where each setting lives, how saving works, and the sidebar, instructions, paths, cleanup and project appearance settings.
---

## Pages and search

Settings is one page per section, at `/settings/<section>`, grouped down the side:

| Group       | Sections                                                                 |
| ----------- | ------------------------------------------------------------------------ |
| General     | Account, Appearance, Keyboard, Editor, Notifications, Calendars, Sidebar |
| AI          | Models, Instructions, Image generation, Tools, skills and MCP            |
| Work        | Workflow, Workflow stages, Projects, GitHub, Jira                        |
| Connections | Instances, Browser, Browser extension, [Frame](/docs/frame/overview/)    |
| This Mac    | Mac app window, Background, macOS permissions, Simulators                |
| Advanced    | Advanced (listen address, ports and browser address)                     |

The side list's top row has two icon buttons, Back to Visor and the collapse toggle. Collapsed, the list becomes a rail with the two stacked.

`/settings` opens the first section, or the list of sections on a phone. Image generation shows only where the build has its sign-in, and This Mac's sections only in the Mac app on its own backend. Google and Home Assistant connect on the Bot's Connectors page. Discord, Vaultwarden, Homepage, Immich and Beszel live there too. See [Google](/docs/connect/google/), [Home Assistant](/docs/connect/home-assistant/), [Discord](/docs/connect/discord/), [Immich](/docs/connect/immich/) and [Beszel](/docs/connect/beszel/).

A switch, or a pick of a few like Manual or Auto, applies the moment you change it, and so does turning a view on or off in Sidebar. If the save fails, it flips back and a message says why. **Start assigned Jira tickets automatically** asks before it turns on, since agents then start work on their own.

Everything you type or arrange, like paths, numbers, the rail's order or a Jira mapping, waits for the save bar, which names what it holds. Every section shares that draft, so changes made on one page stay while you move to another. **Save changes** saves them all, and **Discard** drops them. A switch you flip meanwhile saves on its own and stays when you save or discard the rest. Leaving Settings with unsaved changes asks first. A theme being edited asks before leaving its page. A workflow's stages save with their own **Save workflow**, switches included.

Search in the side list matches each setting's name, the section's name and a few other words, and lists the results by section. A result opens its page, scrolls to the setting and focuses it.

To go through first-run setup again, open Settings, Account and choose **Run setup again**. Everything you set before stays until you change it.

## Sidebar

Settings, Sidebar arranges the rail and turns features off. It needs no restart.

- Each feature's switch applies at once. Drag a row, or focus it and press Alt+Up or Alt+Down, to move it. Add a divider to start a group and remove one to join two. The order and dividers wait for **Save changes**. Reset to default puts the rail's original groups back for you to save, and turns every feature back on at once.
- Development and Chats are always on. A feature turned off leaves the rail, the command palette, the Mac app's Go menu and its key, its rows in Needs you, and the list of keys in Settings, Keyboard. Its pages say that it's turned off, with a link back here.
- Calendar off stops event reminders and their Needs you rows on every device. To-dos off does the same for to-dos.
- Bot off hides the Bot's pages and its cron list, but its crons, heartbeat and connectors keep running.

GitHub needs the `gh` CLI and Jira needs a Jira token. Without them, those views leave the rail, the palette and the Go menu. See [GitHub](/docs/connect/github/) and [Jira](/docs/connect/jira/).

## Global instructions

Settings, Instructions edits two of your own files in the Markdown editor, each with its own Save and Discard. Both live in the profile folder, `~/.config/visor` by default. Visor reads them each turn into every conversation on the instance: chats with and without a project, tasks, crons and subagents. A missing or empty file adds nothing.

- `AGENTS.md` goes first in the system prompt and tells the agent that more specific instructions win where they disagree: a repository's `AGENTS.md`, the conversation's own instructions, then what you say in it.
- `APPEND_SYSTEM.md` goes in as written after every other shared section, like `APPEND_SYSTEM.md` for Pi in the terminal. Only the conversation's own instructions come after it.

Either file can be a symbolic link, for example to `~/.pi/agent/` so Pi in the terminal shares it. Settings shows the path and, for a link, its target. Saving writes through the link and keeps it. Saving through a link to a file that doesn't exist yet creates the file where the link points.

A missing file says saving creates it. A file Visor can't read or write shows a plain error, and Save stays off, so nothing is overwritten. A sandboxed conversation can't read or change these files, since the sandbox hides the profile. Ordinary conversations run without a sandbox, so an agent there can read them like any program you run. A link's target is only as protected as its own folder.

## Paths and ports

![Settings, Projects, with the project list and Add a project, the visor CLI panel, Jira tickets start in and the Worktree folder](../../../../assets/screenshots/settings-projects.webp)

| Setting                       | Used for                                                                                      |
| ----------------------------- | --------------------------------------------------------------------------------------------- |
| Projects                      | The repositories chats, tickets and Board tasks work in, from anywhere on this computer       |
| Jira tickets start in         | The project a Jira ticket works in, until its worktree exists. Shown once a Jira token is set |
| Worktree folder               | Each coding task's worktree, unless its project has a worktree folder of its own              |
| Agents directory, under Tools | Global subagent definitions offered by `@` and `list_agents`                                  |
| Ports, under Advanced         | The range assigned to dev servers                                                             |

Settings, Projects lists your projects with **Add a project**, and holds Jira tickets start in and the default Worktree folder. Each project shows the provider the [`visor` CLI](/docs/settings/cli/#what-it-offers-visor) manages its worktrees with. Each project's pencil opens **Edit project**, where it can name a worktree folder of its own. See [projects and worktrees](/docs/using/projects-and-worktrees/).

Agents directory sits beside Skills directory under Tools, skills and MCP. It defaults to `~/.pi/agent/agents`, or `agents` under `PI_CODING_AGENT_DIR` when set. Changes apply to the next catalog read and delegation without restarting. A project's `.pi/agents` definitions are added to the global ones and override any with the same name.

Project and folder changes apply to new tasks immediately. Network, browser and Jira intake changes need a restart.

## Workflow

Settings, Workflow holds **Default mode for new tasks**, Manual or Auto. Manual pauses after each stage. Auto keeps going until Visor needs you. Once a Jira token is set, it also offers **Start assigned Jira tickets automatically** and **Check Jira every** so many seconds. See [how Visor works](/docs/getting-started/how-visor-works/).

### Chat cleanup

Settings, Workflow also controls how long chats are kept. By default, Visor removes chats outside a project two days after their last message and project chats after 30 days. Chats outside a project include cron runs, Discord DMs and the day's voice chats. Set either duration to `0` to keep those chats.

Cleanup never removes tickets or Kanban tasks. It also keeps a chat that is:

- Pinned, running, waiting on your answer or blocked.
- In a worktree with uncommitted changes.
- Snoozed, until it wakes.
- Linked from a to-do, an event or an agent schedule, or made into a Board card.

The cleanup task checks every hour. Setting changes take effect on its next check.

## Workflow stages

Settings, Workflow stages sets the stages that tickets and coding tasks go through, in order. Visor ships a plain workflow, Research to Babysit, that suits any repository. Change it to fit your team, then choose **Save workflow**.

The canvas draws each stage as a numbered circle in the order it runs, with its name and tags for its rules: **Off**, **Read-only**, **Can skip**, **Needs PR**, **Jira**, and **Worktree** on the first stage that can change files, where the worktree is made. A stage that's off has a dashed ring. Click a stage, or focus it and press Enter, to pick it and change it below, or **Add stage** at the end of the rail. Its lines, as the legend under it says:

- **Next stage**, a solid arrow from each stage to the one after it.
- **Can be left out**, a dashed arc over a stage the first stage can skip, from the stage before it to the one after.
- **The picked stage can go back**, arcs from the picked stage to the earlier stages it can return to.

To connect stages, drag from a stage's right handle onto the stage that should come next. That stage moves to straight after it, since each stage has one next stage. Drag from a stage's top handle onto an earlier stage that can change files to let it go back there. A stage it can't go to is marked as refused. Focus a way back and press Delete to remove it. Drag a stage, or pick it and use the arrow keys, to move it on the canvas. **Save workflow** keeps where every stage sits, and **Tidy up** puts them all back in a row. Drag the background to pan, pinch or hold Ctrl and scroll to zoom, and **Fit to view** brings every stage back into view. Plain scrolling scrolls the page.

Everything the canvas does, the stage's form does too: **Move earlier** and **Move later**, **Can go back to** and the switches. Where the page hasn't room for six stages side by side, like on a phone or in a narrow window with the Settings list open, the stages show as a list instead. It runs top to bottom, each stage says where it can go back to, and the picked stage's form sits below it. On a phone, a stage opens in a sheet.

For the picked stage:

- **Name** is what you see everywhere the stage shows.
- **What the agent is told** at the start of the stage. Name your own skills here, like the ones your team uses for code style or browser sign-in, and any [add-on skill](/docs/install/first-launch/#6-skills) after the bundled skill it builds on. It's written in Markdown, in the same editor as Settings, Instructions, and **Preview** shows it rendered.
- **Commands that check the work** go one per line in a small shell editor with a number for each line. Visor names them to the agent in that stage. Up to 20, each up to 500 characters.
- **Run this stage** off keeps it in the list without running it.
- **Read-only** stops file edits, commands that change things, preparing a worktree and starting chats.
- **The first stage can leave it out** lets the first stage skip it for work that doesn't need it, like Reproduce for a fix with nothing to reproduce. A stage left out shows as not needed.
- **Needs a pull request to finish** means the stage can't be reported done until a pull request is linked, as Publish does.
- **Jira tickets can move here** lets the agent move its ticket in that stage, Publish and Babysit by default.
- **Can go back to** picks the earlier stages that can change files that the agent may return to from this one, like when a review finds real rework. A next stacked part starts again at the earliest of them.
- **Move earlier**, **Move later**, **Duplicate** and **Remove** change the stages. Remove is only here, never a key on the canvas.

Under **Pull requests and Jira**, **Open pull requests as drafts** opens them as drafts for you to mark ready, and **Statuses tickets can move to** limits where the agent can move a ticket, like `In Review`. With a board from Jira, its statuses show as chips to pick. Add any other status by name under **Add status**, with Enter or a comma. One the board doesn't have is marked **not on the board**. With none picked, any status is allowed. Agents still only move a ticket, never comment or change anything else.

Work starts at the first stage that runs, which plans the rest. When it's done, the work's stages are the ones that run, without those it left out. Changes apply to work that hasn't finished its first stage yet. Work past it keeps the stages it planned, with their names, instructions and rules as they are now. When the work gets to a planned stage you removed, Visor skips it.

Visor's own rules don't change with the workflow. Agents never merge, deploy or push the default branch. A workflow needs at least one stage that runs, and the first one that runs can't be one the work leaves out.

**Import workflow file** fills the form from a JSON file, like one a teammate shared, **Export workflow file** saves the form as one, and **Use the default workflow** puts Visor's back. None of them saves until you do. A workflow file lists its stages in order:

```json
{
  "stages": [
    {
      "id": "research",
      "name": "Research",
      "instructions": "Read the ticket and the repository...",
      "commands": [],
      "enabled": true,
      "readOnly": true,
      "skippable": false,
      "requiresPullRequest": false,
      "movesJira": false,
      "returnsTo": []
    },
    {
      "id": "implement",
      "name": "Implement",
      "instructions": "Follow the `team-style` skill for the code you touch.",
      "commands": ["bun run check", "bun test"],
      "enabled": true,
      "readOnly": false,
      "skippable": false,
      "requiresPullRequest": false,
      "movesJira": false,
      "returnsTo": []
    }
  ],
  "jira": { "moveTo": ["In Review"] },
  "pullRequests": { "draft": false }
}
```

Work in flight and its agent call a stage by its `id`. An id is lowercase letters, digits and hyphens, starting with a letter, up to 40 characters. A stage you add in Settings gets an id of its own, like `stage-k3x9q2ab`. That id never changes and is never reused, so renaming the stage or removing another stage never mixes up work in flight.

## Models

![Settings, Models, with the Default model picker, Thinking, Fast mode, Keep conversations cached for, Custom model IDs and the top of Models in the picker](../../../../assets/screenshots/settings-models.webp)

Settings, Models chooses the default model and thinking level for new tasks and chats, fast mode, and how long conversations stay in the provider's cache. **Models in the picker** chooses which models the pickers offer, provider by provider. See [favorites and models in the picker](/docs/connect/models/#favorites-and-models-in-the-picker). [Model providers](/docs/connect/models/) covers signing in to providers, unavailable models and fast mode.

## GitHub

![Settings, GitHub, where Repositories is set to All, Only mine or Only my organizations'](../../../../assets/screenshots/settings-github.webp)

Settings, GitHub chooses whose pull requests and runs appear on this instance: **All**, **Only mine** or **Only my organizations'**. It isn't shared with linked instances, and it doesn't limit Visor's own `gh` calls. See [GitHub](/docs/connect/github/).

## Jira

Settings, Jira shows the Jira site and account Visor reads as, the **Default board** devices open until they pick their own, the **Project keys Visor links**, **Refresh boards**, and the workflow mapping from the default board's columns to Visor's stages. See [Jira](/docs/connect/jira/#settings-jira).

## Project appearance

Choose **Edit project** from the project's ellipsis or context menu. The page has a display name, bar color and icon, labelled color swatches, a sidebar preview, Save and Cancel. The folder path stays in an expandable detail.

Colors use the theme palette. The automatic icon searches the project's ICO, PNG, GIF, WebP and JPEG favicons, preferring ones at the root over those nested in app and package folders. Missing, unsafe, oversized or SVG-only icons fall back to the folder icon. You can choose Folder, Code, Globe, Terminal or Book instead.

Appearance stays on this instance and follows the project in sidebar rows, cards, project headers, new chats and search results. A display name change never renames the repository folder or changes its Git identity, chats or pins.
