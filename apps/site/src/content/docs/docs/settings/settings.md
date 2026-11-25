---
title: Settings
description: Where each setting lives, how saving works, and the sidebar, instructions, paths, cleanup and project appearance settings.
---

## Pages and search

Settings is one page per section, at `/settings/<section>`, grouped down the side:

| Group       | Sections                                                                                                                  |
| ----------- | ------------------------------------------------------------------------------------------------------------------------- |
| General     | Account, Appearance, Keyboard, Editor, Notifications, Calendars, Sidebar                                                  |
| AI          | Models, Instructions, Memory, Image generation, Tools, skills and MCP                                                     |
| Work        | Workflow, Workflow stages, Projects, GitHub, Jira                                                                         |
| Connections | Instances, Browser, Browser extension, [Frame](/docs/frame/overview/)                                                     |
| This Mac    | Mac app window, Background, macOS permissions, Simulators                                                                 |
| Advanced    | [Backups](/docs/install/data/#backups), Advanced (listen address, ports, browser address, Orchestrator and error reports) |

The side list's top row has two icon buttons, Back to Visor and the collapse toggle. Collapsed, the list becomes a rail with the two stacked.

`/settings` opens the first section, or the list of sections on a phone. Image generation shows only where the build has its sign-in, and This Mac's sections only in the Mac app on its own backend. The same goes for Browser's **Let linked instances use this Mac's browser pane**, which [lends the pane](/docs/settings/desktop/#chats-from-linked-instances) to linked instances' chats. Google and Home Assistant connect on the Bot's Connectors page. Discord, Vaultwarden, Homepage, Immich and Beszel live there too. See [Google](/docs/connect/google/), [Home Assistant](/docs/connect/home-assistant/), [Discord](/docs/connect/discord/), [Immich](/docs/connect/immich/) and [Beszel](/docs/connect/beszel/).

A switch, or a pick of a few like Manual or Auto, applies the moment you change it, and so does turning a view on or off in Sidebar. If the save fails, it flips back and a message says why. **Start assigned Jira tickets automatically** asks before it turns on, since agents then start work on their own.

Everything you type or arrange, like paths, numbers, the rail's order or a Jira mapping, waits for the save bar, which names what it holds. Every section shares that draft, so changes made on one page stay while you move to another. **Save changes** saves them all, and **Discard** drops them. A switch you flip meanwhile saves on its own and stays when you save or discard the rest. Leaving Settings with unsaved changes asks first. A theme being edited asks before leaving its page. A workflow's stages save with their own **Save workflow**, switches included.

Search in the side list matches each setting's name, the section's name and a few other words, and lists the results by section. A result opens its page, scrolls to the setting and focuses it.

To go through first-run setup again, open Settings, Account and choose **Run setup again**. Everything you set before stays until you change it.

## Sidebar

Settings, Sidebar arranges the rail and turns features off. It needs no restart.

- Each feature's switch applies at once. Drag a row, or focus it and press Alt+Up or Alt+Down, to move it. Add a divider to start a group and remove one to join two. The order and dividers wait for **Save changes**. Reset to default puts the rail's original groups back for you to save, and turns every feature back on at once.
- Development and Chats are always on. A feature turned off leaves the rail, the command palette, the Mac app's Go menu and its key, its rows in Needs you, and the list of keys in Settings, Keyboard. Its pages say that it's turned off, with a link back here.
- Calendar off stops event reminders and their Needs you rows on every device. Todos off does the same for todos.
- Bot off hides the Bot's pages and its cron list, but its crons, heartbeat and connectors keep running.

GitHub needs the `gh` CLI and Jira needs a Jira token. Without them, those views leave the rail, the palette and the Go menu. See [GitHub](/docs/connect/github/) and [Jira](/docs/connect/jira/).

## Instructions and subagents

Settings, Instructions and subagents edits your instructions files, your [subagent definitions](/docs/using/subagents/) and your [councils](/docs/using/councils/) in the Markdown editor. **All projects** shows what every conversation gets, and each project's tab shows that project's own files. Pick a file in the list and it opens beside it, with its own Save and Discard.

An unsaved edit stays while you open another file or another project, and the list marks the file **Unsaved**. Visor asks before you leave the page with one. Edit project links here with its project picked.

Beside the list, the editor fills the card down to Discard and Save, so it has no bar to drag. Where the list sits above it, on a narrow window, drag the bar along the editor's bottom edge to make it taller or shorter. The other Markdown editors in Visor have the bar too, and a stage's prompt has it once the stage's form stacks into one column. Each place keeps its own height on this device, and the files on this page share one. A double click on the bar puts the height back.

A file with saved text opens on Preview, and a new or empty one, or one with unsaved text, on Write. Press Enter on its tabs, or `i` with Vim on, to start writing.

Markdown editors have a **Focus** button beside Write and Preview. It fills the window with the same editor, so the text, the cursor and undo come along, and the page's Save sits at the top. Press it again, or Esc, to go back. With Vim on, the first Esc leaves insert mode and the second leaves focus mode. Going in or out never saves or discards anything. A comment box among a file's lines in Code has no Focus button.

Ctrl+S, or ⌘S on a Mac, saves from any Markdown editor whose page has a Save, in focus mode or not. That covers instructions files and definitions, the persona, the heartbeat, a cron's prompt, a description and the workflow. Code saves a file with the same key, so changing **Save the file or form you're editing** in Settings, Keyboard changes both. In a comment box, which sends with its own button, and in a todo's notes, which save with the dialog's Save, the key does nothing.

### Global instructions

**All projects** has your own `AGENTS.md`. It lives in the profile folder, `~/.config/visor` by default. Visor reads it each turn into every conversation on the instance: chats with and without a project, tasks, crons and subagents. A missing or empty file adds nothing.

It goes first in the system prompt and tells the agent that more specific instructions win where they disagree: a project's `AGENTS.md`, the conversation's own instructions, then what you say in it.

The file can be a symbolic link, for example to `~/.pi/agent/AGENTS.md` so Pi in the terminal shares it. Settings shows the path and, for a link, its target. Saving writes through the link and keeps it. Saving through a link to a file that doesn't exist yet creates the file where the link points.

A missing file says saving creates it. A file Visor can't read or write shows a plain error, and Save stays off, so nothing is overwritten. A sandboxed conversation can't read or change this file, since the sandbox hides the profile. Ordinary conversations run without a sandbox, so an agent there can read it like any program you run. A link's target is only as protected as its own folder.

### A project's AGENTS.md

A project's tab opens the `AGENTS.md` at the project's root. Visor reads it each turn into every conversation that works in the project: chats, tickets, tasks and their subagents. It goes after your global instructions and wins where the two disagree.

- A conversation reads the file in the folder it works in. In a worktree that's the worktree's own copy.
- Visor reads `AGENTS.md`, or `CLAUDE.md` when a folder has no `AGENTS.md`. For a project with only a `CLAUDE.md`, the page says Visor loads that file. Saving an `AGENTS.md` there replaces it.
- A folder inside the project can have its own file. Visor adds it once the agent reads, edits or writes a file under that folder, and it stays for the rest of the conversation. Commands, `grep` and `find_files` don't add one.
- Visor skips a folder that Git ignores, like `node_modules`, so a package's own instructions stay out. An ignored file still loads when its folder isn't ignored.
- Visor cuts a file at 60,000 characters. It loads up to 120,000 characters of the project's files and another 120,000 of folders' files, from at most 30 folders in one conversation.
- A chat outside every project loads none. Neither does one that works in your home folder.
- A sandboxed chat skips a file that links to something the sandbox hides.

Saving changes the file in your checkout, and Visor doesn't commit it. A worktree has its own copy of the repository, so new worktrees get the change once it's committed.

### Subagents

The list shows each definition with its icon and color, and the folder it's in. **New** asks for a name and starts the definition from a short template. The file goes in Visor's folder, which is `agents` in the profile folder under **All projects** and `.visor/agents` in a project. A definition that already exists saves where it is.

- The editor holds the whole file, front matter included. Its heading shows the icon, color, model and thinking level Visor reads from the text as you type.
- Visor checks the front matter before it saves. With a mistake in it, the page says what's wrong and Save stays off. The list marks a file that already has a mistake **Has a mistake**, and it still opens so you can fix it.
- **Rename** changes the file's name, which is the name conversations mention. **Delete** removes the file. For a symbolic link, both act on the link and leave the file it points to.
- A project's tab lists its own definitions first, then the ones from **All projects**. **Replaced** marks a definition that another one of the same name wins over. See [where definitions come from](/docs/using/subagents/#where-definitions-come-from).

A project's definitions are files in your checkout, like its `AGENTS.md`. A worktree with definitions of its own uses those, so new worktrees get a change once it's committed.

### Councils

**Councils** lists your [council files](/docs/using/councils/#council-files) under the subagents, each with the folder it's in: **Profile folder** or **Pi prompts** under **All projects**, and `.visor/councils` or `.pi/prompts` in a project. Only Pi prompts with a `bestOfN` block show, and one in a subfolder shows by its own name.

- **New** asks for a name and starts the council from a template that runs as it is, with two Reviewer workers and a Reviewer that checks them. The file goes in Visor's folder, `councils` in the profile folder under **All projects** and `.visor/councils` in a project.
- The editor holds the whole file. Its heading sums up what Visor reads from the text as you type, like "Council for all projects · 2 workers · 1 reviewer · Review only", with any models the lineup names.
- Visor checks the text before it saves. With a mistake in it, the page says what's wrong and that conversations can't start the council until it's fixed, and Save stays off. A Pi prompt saved without its `bestOfN` block would stop being a council, so the page says "Keep the bestOfN block, or this stops being a council." The list marks a file that already has a mistake **Has a mistake**, and it still opens so you can fix it.
- **Rename** changes the file's name, which conversations mention after `@council:`. **Delete** removes the file. For a symbolic link, both act on the link and leave the file it points to.
- A project's tab lists its own councils first, then the ones from **All projects**. **Replaced** marks a council that another one of the same name wins over, and **Replaces** one that wins over another. See [where Visor finds them](/docs/using/councils/#where-visor-finds-them).

When a folder holds more councils or files than Visor reads, the list says so under the folder's councils.

## Paths and ports

![Settings, Projects, with the project list and Add a project, and the visor CLI panel](../../../../assets/screenshots/settings-projects.webp)

| Setting                                            | Used for                                                                                |
| -------------------------------------------------- | --------------------------------------------------------------------------------------- |
| Projects                                           | The repositories chats, tickets and local tasks work in, from anywhere on this computer |
| Agents directory, under Instructions and subagents | Global subagent definitions offered by `@` and `list_agents`                            |
| Ports, under Advanced                              | The range assigned to dev servers                                                       |

Settings, Projects lists your projects with **Add a project**. Each project's worktrees go in a folder beside it, like `~/development/site.worktrees` for `~/development/site`. Each project shows the provider the [`visor` CLI](/docs/settings/cli/#what-it-offers-visor) manages its worktrees with. Each project's pencil opens **Edit project**, where it can name a worktree folder and a workflow of its own. See [projects and worktrees](/docs/using/projects-and-worktrees/). Settings, Jira links each Jira project key to the projects its tickets work in and the workflow they follow. See [Jira](/docs/connect/jira/#intake).

**Clone folder**, under the project list, is where this instance clones a repository it hasn't got, when another of your linked instances sends it a run. It's empty by default, which refuses. See [the clone folder](/docs/using/orchestration/#the-clone-folder).

Agents directory sits under Subagents in Instructions and subagents, on the All projects tab. Skills directory is on the Skills tab of Tools, skills and MCP. It defaults to `~/.pi/agent/agents`, or `agents` under `PI_CODING_AGENT_DIR` when set. Changes apply to the next catalog read and delegation without restarting. Visor also reads `agents` in the profile folder, and a project's `.visor/agents` and `.pi/agents`, whose definitions override global ones with the same name. See [subagents](/docs/using/subagents/#where-definitions-come-from).

Project and folder changes apply to new tasks immediately. Network, browser and Jira intake changes need a restart.

## Workflow

Settings, Workflow holds **Default mode for new tasks**, Manual or Auto. Manual pauses after each stage. Auto keeps going until Visor needs you. Once a Jira token is set, it also offers **Start assigned Jira tickets automatically** and **Check Jira every** so many seconds. See [how Visor works](/docs/getting-started/how-visor-works/).

### Chat cleanup

Settings, Workflow also controls how long chats are kept. By default, Visor removes chats outside a project two days after their last message and project chats after 30 days. Chats outside a project include cron runs, Discord DMs and the day's voice chats. Set either duration to `0` to keep those chats.

Cleanup never removes tickets or local tasks. It also keeps a chat that is:

- Pinned, running, waiting on your answer or blocked.
- In a worktree with uncommitted changes.
- Snoozed, until it wakes.
- Linked from a todo, an event or an agent schedule.

The cleanup task checks every hour. Setting changes take effect on its next check.

## Workflow stages

Settings, Workflow stages sets the stages that tickets and coding tasks go through, in order. Visor ships two workflows. **Default** runs Research to Babysit and suits any repository. **Research only** has one read-only stage, Research, which answers what was asked and changes no files. Change them to fit your team, then choose **Save workflow**.

### Workflows

The row at the top lists **Default** first, then your other workflows. Pick one to show its stages below.

- **New workflow** adds a workflow named "New workflow" with Default's stages.
- **Duplicate** copies the shown workflow, like "Research only copy".
- **Rename** names the shown workflow. Its id stays the same, so work that follows it keeps following it.
- **Remove** asks first. Projects and work that follow the workflow follow Default instead, and so do the tickets of any Jira key that picked it. The confirmation names those keys.

Default can't be renamed or removed. Research only can, like any workflow you made.

One **Save workflow** saves every workflow, and a removed workflow goes when you save. Visor keeps up to 10 workflows beside Default. They share a limit of about 24,000 characters, so long instructions in one leave less room for the others. Past either limit, the row says so and Save stays off. While another section has unsaved changes, the page says "Save or discard your other changes to edit the workflow."

A Jira ticket follows the workflow its project key picks in [Settings, Jira](/docs/connect/jira/#intake). Local tasks and chats in a project follow the workflow the project picks under [Edit project](/docs/using/projects-and-worktrees/#a-projects-workflow). Anything else follows Default. A conversation can also [name a workflow](/docs/using/conversations/#workflows) with `@workflow:`.

### Stages

The canvas draws each stage as a numbered circle in the order it runs, with its name and tags for its rules: **Off**, **Read-only**, **Can skip**, **Needs PR**, **Jira**, **Council** when it names one, how many checks it runs, and **Worktree** on the first stage that can change files, where the worktree is made. A stage that's off has a dashed ring. Click a stage, or focus it and press Enter, to pick it and change it below, or **Add stage** at the end of the rail. Its lines, as the legend under it says:

- **Next stage**, a solid arrow from each stage to the one after it.
- **Can be left out**, a dashed arc over a stage the first stage can skip, from the stage before it to the one after.
- **The picked stage can go back**, arcs from the picked stage to the earlier stages it can return to.

To connect stages, drag from a stage's right handle onto the stage that should come next. That stage moves to straight after it. Each stage has one next stage, apart from the fork into the [split lane](#the-split-lane), which Visor draws itself. Drag from a stage's top handle onto an earlier stage that can change files to let it go back there. A stage it can't go to is marked as refused. Focus a way back and press Delete to remove it. Drag a stage, or pick it and use the arrow keys, to move it on the canvas. **Save workflow** keeps where every stage sits, and **Tidy up** puts them all back in a row. Drag the background to pan, pinch or hold Ctrl and scroll to zoom, and **Fit to view** brings every stage back into view. Plain scrolling scrolls the page.

Everything the canvas does, the stage's form does too: **Move earlier** and **Move later**, **Can go back to** and the switches. Where the page hasn't room for six stages side by side, like on a phone or in a narrow window with the Settings list open, the stages show as a list instead. It runs top to bottom, each stage says where it can go back to, and the picked stage's form sits below it. On a phone, a stage opens in a sheet.

For the picked stage:

- **Name** is what you see everywhere the stage shows.
- **What the agent is told** at the start of the stage. Name your own skills here, like the ones your team uses for code style or browser sign-in, and any [add-on skill](/docs/install/first-launch/#8-skills) after the bundled skill it builds on. It's written in Markdown, in the same editor as Settings, Instructions, and **Preview** shows it rendered.
- **Commands that check the work** go one per line in a small shell editor with a number for each line. Visor names them to the agent in that stage. Up to 20, each up to 500 characters.
- **Run this stage** off keeps it in the list without running it.
- **Read-only** stops file edits, commands that change things, preparing a worktree and starting chats.
- **The first stage can leave it out** lets the first stage skip it for work that doesn't need it, like Reproduce for a fix with nothing to reproduce. A stage left out shows as not needed.
- **Needs a pull request to finish** means the stage can't be reported done until a pull request is linked, as Publish does.
- **Jira tickets can move here** lets the agent move its ticket in that stage, Publish and Babysit by default.
- **Council** picks a [council](/docs/using/councils/#a-council-on-a-workflow-stage) for the stage, or **None**. As the form says, "Visor proposes this council when work reaches the stage. In Auto it starts by itself." The list holds your global councils and every project's, each marked **reviews** or **makes changes**, or **can't run** when its file has a mistake. A council that's gone shows as **missing**. Work in a project that has no council of that name does the stage itself. The split lane's Split and Run stages can't name one.
- **Can go back to** picks the earlier stages that can change files that the agent may return to from this one, like when a review finds real rework. A next stacked part starts again at the earliest of them.
- **Move earlier**, **Move later**, **Duplicate** and **Remove** change the stages. Remove is only here, never a key on the canvas.

**Pull requests and Jira** applies to every workflow. **Open pull requests as drafts** opens them as drafts for you to mark ready, and **Statuses tickets can move to** limits where the agent can move a ticket, like `In Review`. With a board from Jira, its statuses show as chips to pick. Add any other status by name under **Add status**, with Enter or a comma. One the board doesn't have is marked **not on the board**. With none picked, any status is allowed. Agents still only move a ticket, never comment or change anything else.

Work starts at the first stage that runs, which plans the rest. When it's done, the work's stages are the ones that run, without those it left out. Changes apply to work that hasn't finished its first stage yet. Work past it keeps the stages it planned, with their names, instructions and rules as they are now. When the work gets to a planned stage you removed, Visor skips it.

Visor's own rules don't change with the workflow. Agents never merge, deploy or push the default branch. A workflow needs at least one stage that runs, and the first one that runs can't be one the work leaves out.

**Import workflow file** and **Export workflow file** act on the shown workflow. Import fills its stages from a JSON file, like one a teammate shared. On Default it also takes the file's pull request and Jira rules. Export saves the shown workflow as a file, with the pull request and Jira rules every workflow shares. **Use the default workflow** on Default puts Visor's stages and rules back, and **Use the shipped Research only** on Research only puts its stage back. A workflow you made has no such button. None of them saves until you do. A workflow file lists its stages in order:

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

### The split lane

With [Orchestrator](#orchestrator) on, every workflow gains a split lane, the stages a ticket or local task goes through when it [splits into runs](/docs/using/orchestration/). In a workflow that changes files, Visor adds Split, Run and Combine before the first stage that can go back to an earlier one. In Default that's Validate. In a workflow that changes no files, like Research only, the lane is Split, Run and Report, at the end.

The canvas forks after the first stage. One way, labelled **Do it here**, holds the stages work does itself when it doesn't split, like Branch, Reproduce and Implement in Default. The other, labelled **Split it**, holds the lane. Both ways join at the stage after the lane. The list shows the same stages under **Stages**, **Do it here**, **Split it** and **Then**.

The lane's stages stay together. A lane stage moves only within the lane, and any other stage moves past the whole lane, never into it. The canvas refuses a next line that would take a stage into the lane or out of it. Lane stages can't be duplicated or removed, so turn the Split stage off to stop a workflow splitting. Everything else about a lane stage changes as it does for any stage. A stage after the lane can go back to Run and Combine.

A lane stage's form has **What this stage does**:

- **Waits for Start** is the stage where the agent proposes the lines. It ends when you press Start.
- **Starts runs** is the stage where Visor starts a run for each line. It waits until every run has handed back.
- **The work itself** is an ordinary stage, like Combine or Report.

A lane needs one stage that waits for Start and, after it, one that starts runs. The stage that starts runs has **A run hands back after**. Each run does the stages from the fork through the one it names, for its own part, then hands its branch back. **The last stage it stands in for** is the last stage of **Do it here**. The other choices are the stages outside the lane. A run has to hand back before any stage that opens a pull request or moves a ticket. In Default, runs hand back after Validate.

A run a chat starts doesn't go through the lane, but it stops by default where this setting says, even with Orchestrator off. See [runs from a chat](/docs/using/orchestration/#runs-from-a-chat).

Turning Orchestrator on doesn't count as an edit. Visor shows its own lane in each workflow, and when you save a workflow with Orchestrator on, that lane becomes the workflow's own. Turning Orchestrator off hides every lane and the ways back to it, and new work stops using them. Visor keeps them in the workflow. Saving with Orchestrator off puts each hidden lane back where it was, and it shows again when you turn Orchestrator on.

## Orchestrator

The **Orchestrator** switch in Settings, Advanced lets tickets and local tasks split their work into runs through the [split lane](#the-split-lane). It's off by default and saves the moment you flip it. A chat starts runs with the switch on or off. See [splitting work](/docs/using/orchestration/).

## Models

![Settings, Models, with the Default model picker, Thinking, Fast mode, Keep conversations cached for, Custom model IDs and the top of Models in the picker](../../../../assets/screenshots/settings-models.webp)

Settings, Models chooses the default model and thinking level for new tasks and chats, fast mode, and how long conversations stay in the provider's cache. **Models in the picker** chooses which models the pickers offer, provider by provider. See [favorites and models in the picker](/docs/connect/models/#favorites-and-models-in-the-picker). [Model providers](/docs/connect/models/) covers signing in to providers, unavailable models and fast mode.

## GitHub

![Settings, GitHub, where Repositories is set to All, Only mine or Only my organizations'](../../../../assets/screenshots/settings-github.webp)

Settings, GitHub chooses whose pull requests and runs appear on this instance: **All**, **Only mine** or **Only my organizations'**. It isn't shared with linked instances, and it doesn't limit Visor's own `gh` calls. See [GitHub](/docs/connect/github/).

## Jira

Settings, Jira shows the Jira site and account Visor reads as, the **Default board** devices open until they pick their own, the **Project keys Visor links** with each key's projects and workflow, **Refresh boards**, and the workflow mapping from the default board's columns to Visor's stages. See [Jira](/docs/connect/jira/#settings-jira).

## Project appearance

Choose **Edit project** from the project's ellipsis or context menu. The page has a display name, bar color and icon, labelled color swatches, a sidebar preview, Save and Cancel. The folder path stays in an expandable detail.

Colors use the theme palette. The automatic icon searches the project's ICO, PNG, GIF, WebP and JPEG favicons, preferring ones at the root over those nested in app and package folders. Missing, unsafe, oversized or SVG-only icons fall back to the folder icon. You can choose Folder, Code, Globe, Terminal or Book instead.

Appearance stays on this instance and follows the project in sidebar rows, cards, project headers, new chats and search results. A display name change never renames the repository folder or changes its Git identity, chats or pins.

## Error reports

Visor can send crash and error reports to Sentry (sentry.io) so bugs get found and fixed. It's off by default. Nothing loads or leaves your computer until you turn on **Send error reports** in Settings, Advanced. The switch saves the moment you flip it, and turning it off stops sending right away.

A report has the error's message, the stack trace, Visor's version and build, and your operating system, plus your browser for the web app. Visor takes file names, paths, links, quoted text and anything that looks like a secret out of the message, and cuts it to 200 characters. The stack trace names Visor's own code, with the folders it sits in and the address you reached Visor at left out.

The backend also sends stats for each agent run: its model and provider, how long it took and whether it failed, and the name of each tool it called, also with how long it took and whether it failed. A tool from an MCP server is only ever called "mcp", since its names can say who you work for. Nothing else about a run goes with them. A run that's already going when you turn reports on isn't counted, and the next one is. They stop when you turn reports off.

A report never has your code, file contents, prompts or chat messages. It never has what agents were asked or answered, a tool's arguments or results, or token counts. It never has paths to your files and folders, your IP address or who you are, usage analytics, session recordings or screenshots. Visor also drops the request, the breadcrumbs, the machine's name and any user from every report.

Reports come from three places:

- The backend sends errors nobody caught, failed requests, Pi Durable failures, anything it logs as an error and the run stats above. A Pi Durable failure says which model and provider its run was on. Other errors don't.
- The web app sends errors nobody caught, errors a page throws and failed requests, except ones the app expects like a refusal or a missing item.
- The iPhone app sends crashes and requests that fail with a server error.

The backend decides, and the web app and the iPhone app ask it. On the iPhone the same switch is in Settings, Error reports. Turning the switch on in one starts reporting in the others the next time they open. The iPhone app remembers the last answer so it can report a crash while it launches.

### Turning reports off from the environment

Setting `DO_NOT_TRACK` or `DISABLE_ERROR_REPORTING` to anything but empty, `0` or `false` in the environment Visor runs in turns reports off whatever the switch says. Settings then shows the switch off and disabled, and names the variable. Add the line to your shell profile, like `export DO_NOT_TRACK=1` in `~/.zshrc`.

The backend reads them once, when it starts, so a variable added while Visor runs counts from the next start. The Mac app starts it with [the environment from the last launch](/docs/settings/desktop/#your-shell-environment), so a variable you've just added applies from the next launch, or at once after you stop or restart the backend.

A build made from source has no Sentry address, so Settings says reports are unavailable and nothing loads. Set `VISOR_SENTRY_DSN_SERVER`, `VISOR_SENTRY_DSN_WEB` and `VISOR_SENTRY_DSN_IOS` to try reports against your own Sentry project. Release builds carry Visor's own addresses, and the same variables replace them.
