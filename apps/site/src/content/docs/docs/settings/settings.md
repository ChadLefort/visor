---
title: Settings
description: Where each setting lives, how saving works, and the sidebar, instructions, paths, cleanup and project appearance settings.
---

## Pages and search

Settings has one page per section, grouped in the sidebar. The pictures here show the web app. The web app gives each page an address, `/settings/<section>`, and has these groups:

| Group         | Sections                                                                                                                           |
| ------------- | ---------------------------------------------------------------------------------------------------------------------------------- |
| General       | Account, Appearance, Keyboard, Editor, Notifications, Calendars, Sidebar                                                           |
| AI            | Models, Instructions and subagents, Memory, Providers, Image generation, Tools, skills and MCP                                     |
| Work          | Workflow, Workflow stages, Projects, GitHub, Jira                                                                                  |
| Connections   | Instances, Browser, Browser extension, [Frame](/docs/frame/overview/), Home lab                                                    |
| This computer | Mac app window, Background, macOS permissions, Simulators, [Storage](/docs/install/data/#storage)                                  |
| Advanced      | [Backups](/docs/install/data/#backups), Advanced (listen address, ports, browser address, Orchestrator, updates and error reports) |
| About         | [Help](#help)                                                                                                                      |

`/settings` opens the first section, or the section list on a phone. Image generation appears only in builds that include its sign-in. Mac app window and macOS permissions appear only in the [web-based Mac app](/docs/install/from-source/#the-web-based-app) on its own backend. Background and Browser's **Let linked instances use this Mac's browser pane** ([which shares the pane](/docs/settings/desktop/#chats-from-linked-instances)) appear in that app and in the Linux app, on their own backend.

The Mac app has the same groups and opens on the page you last used. It differs in these:

- **General** also has General, with **Launch Visor at login**, and Authentication, with your password, two-factor codes, passkeys and single sign-on.
- **This computer** has only Permissions and Simulators. The window's look is in Appearance.
- **Advanced** also has Error reports, and an **About** group has Diagnostics, the [Help links](#help) and Open-source notices.

The iPhone app groups its pages differently and has no Simulators page.

Home lab connects [Beszel](/docs/connect/beszel/) and [Homepage](/docs/connect/more-connectors/#homepage), and Frame connects [Immich](/docs/connect/immich/) under **Photos**. What the bot uses, [Discord](/docs/connect/discord/), [Home Assistant](/docs/connect/home-assistant/), [Google](/docs/connect/google/) and [Vaultwarden](/docs/connect/more-connectors/#vaultwarden), is under Bot, Connectors. The iPhone app has no Home lab page and keeps them all in Settings, Connectors.

Saving works in two ways:

- **Immediate.** Switches, small radio picks (like Manual or Auto) and Sidebar feature toggles save immediately. If a save fails, the control reverts and reports the error. **Start assigned Jira tickets automatically** asks for confirmation first, since agents then begin work without asking.
- **Draft bar.** In the web app, text fields, numbers, rail order and Jira mappings collect in one shared draft across all sections. Use **Save changes** to apply them or **Discard** to drop them. Leaving Settings or an unsaved theme editor prompts you first. The Mac app doesn't ask. Models, Workflow and Jira share one draft with the same two buttons, and it waits there until you save it, discard it or quit. The Network fields in Advanced have **Discard** and **Save**, and most other text fields save when you press Return. Workflow stages save separately with **Save workflow**, switches included.

Search in the sidebar matches setting names, section names and keywords. Picking a result in the web app jumps to and focuses the matching control. In the Mac app it opens the page.

To revisit first-run setup without losing existing values, open Settings, Account and choose **Run setup again**.

## Help

Settings, Help links to these docs, the release notes, the form for reporting a problem and the privacy policy. In the Mac and iPhone apps the same links are in Settings under **About**, and on a Mac they are in the **Help** menu too.

## Appearance

Settings, Appearance holds the theme, background, sidebar size and message sides. The sidebar size is **Density** in the Mac app, and the iPhone app has none. **Working pets** is only in the web app.

**Auto**, the first theme, draws One Dark or GitHub Light as each device's system switches between dark and light. What can't tell, like the wall frame and a Voice PE's ring, stays in One Dark.

To make your own theme, pick the one closest to it and click **New theme from** with its name. Set **Name**, **Kind**, **Code colors** and each color, then click **Save theme**. Visor wears it while you edit. **Edit** and **Delete** show up while a theme of yours is picked. You can keep 20.

The app's icon wears your theme's colors. On Windows that covers the window, the taskbar, the tray and Visor's shortcuts, also while Visor is closed. In the Mac and iPhone apps the icon changes when you pick a theme, and stays as it was made with **Auto**. An iPhone can't draw an icon for a theme you made. Turn off **App icon matches the theme** in either app to keep the standard icon. On Linux and in a browser the icon is always the same.

Code colors follow the theme too, and are the same ones its author chose.

**Background** is **Dots**, faint dots behind every page, or **Plain**, with none. It applies on every device and linked instance, and the Mac and iPhone apps have the same choice.

**Messages on opposite sides** puts your messages on the right and replies on the left, like a messaging app. It applies on every device and linked instance, and the iPhone app has the same switch in Settings, Appearance. When it's off, your messages sit in the same column as replies.

**Glass**, in the Mac app and for that Mac only, sets how much shows through the sidebar, popups and controls. **Solid**, the default, draws them opaque. **Regular** lets some through, and **Clear** the most. **Window opacity**, which starts at 100%, and **Conversation width** are beside it, under **Window**.

**Show thinking** shows the model's thinking in Visor's chats, in faint text above each reply and while it streams, on every device and linked instance. It's off until you turn it on, and `/thinking` in a chat flips it too. Providers that redact or encrypt their thinking show nothing for it. An open chat shows the change with its next update. Agent CLIs in the terminal's [chat view](/docs/using/conversations/#chat-view-for-agent-clis) show their thinking whenever they write it, whatever this switch says.

## Sidebar

Settings, Sidebar lets you reorder the rail and toggle features without restarting.

- **Toggles and order.** Feature switches apply immediately. Drag rows (or press Alt+Up / Alt+Down, which the web app's Settings, Keyboard can change) to reorder, and add or remove dividers to group them. In the web app, order and dividers wait for **Save changes**, and **Reset to default** restores the original groups as a draft and re-enables every feature immediately. In the Mac app, all of these save immediately.
- **Hidden features.** Chats and Work stay on. Turning off another feature removes it from the rail, command palette, Mac Go menu, Needs you and Settings, Keyboard. Direct links to disabled pages explain that the feature is off.
- **Background behavior.** Turning Calendar or Todos off stops their reminders and Needs you rows across devices. Turning Bot off hides its pages and cron list, while its crons, heartbeat and connectors keep running.

GitHub requires the `gh` CLI and Jira requires a Jira token; without them, those views stay hidden. See [GitHub](/docs/connect/github/) and [Jira](/docs/connect/jira/).

## Instructions and subagents

Settings, Instructions and subagents edits your instructions files, [subagent definitions](/docs/using/subagents/) and [councils](/docs/using/councils/) in Markdown. **All projects** covers files shared by every conversation, while each project tab shows that project's files. Each file saves or discards independently, keeps unsaved edits when you switch files or projects, and prompts before you leave the page. In the Mac app the edits stay until you save, discard or quit, and a dot marks each file that has some.

Markdown editors open saved files in Preview and empty or edited files in Write (press Enter on tabs, or `i` in Vim mode, to edit). Use **Focus** (**Full view** in the Mac app) to expand the editor to fill the window (Esc exits; in Vim mode, press Esc twice). Ctrl+S (⌘S on macOS) saves any Markdown editor whose page has a Save button, sharing the **Save the file or form you're editing** binding in Settings, Keyboard. It does nothing in Code comment boxes or todo notes.

### Global instructions

**All projects** edits `AGENTS.md` in your profile directory (`~/.config/visor` by default). Visor loads it into the system prompt on every turn for all conversations, including chats, tasks, crons and subagents. More specific instructions take precedence in order: project `AGENTS.md`, conversation instructions, then your message.

The file can be a symlink, such as to `~/.pi/agent/AGENTS.md` to share it with Pi in the terminal. Saving writes through the symlink and creates the target if it doesn't exist yet. Unreadable or unwritable files disable Save. Conversations in a VM can't read the profile directory, whereas normal unsandboxed conversations can read it like any local program.

### A project's AGENTS.md

A project tab opens `AGENTS.md` at the project root. Visor loads it on every turn for chats, tickets, tasks and subagents in that project, after global instructions.

- Conversations read from their working directory, so worktrees use their own copy. Saving edits your checkout without committing; commit changes for new worktrees to pick them up.
- If a directory has no `AGENTS.md`, Visor falls back to `CLAUDE.md`. Saving an `AGENTS.md` replaces it.
- Nested directory instruction files load once the agent reads, edits or writes a file in that directory, and stay loaded for the conversation. Shell commands, `grep` and `find_files` don't trigger them.
- Git-ignored directories (such as `node_modules`) are skipped. Ignored files inside non-ignored directories still load.
- **Limits.** 60,000 characters per file by default. Click **Project files load up to 60,000 characters** at the top of the page to set it from 10,000 to 200,000. Project root files and nested directories each load up to twice that per conversation, across up to 30 nested directories.
- Chats outside projects or in your home directory load no project instructions. Memory reviews skip files outside the project they review, symlinks included.

### Subagents

**New** creates a subagent definition from a template in `<profile>/agents` (All projects) or `.visor/agents` (per project). Existing definitions save in place.

- The editor covers the full file, including front matter, and validates front matter before saving. Invalid files disable Save and show **Has a mistake** in the list.
- **Rename** changes the filename (and the `@` mention name). **Delete** removes the file. On symlinks, both act on the link without touching its target.
- Project tabs list project definitions before global ones, marking overridden definitions **Replaced**. See [where definitions come from](/docs/using/subagents/#where-definitions-come-from).
- Project definitions live in your checkout; commit changes for new worktrees to include them.

### Councils

**Councils** lists [council files](/docs/using/councils/#council-files) from `<profile>/councils` or Pi prompts under **All projects**, and `.visor/councils` or `.pi/prompts` per project. Only Pi prompts with a `bestOfN` block appear.

- **New** creates a runnable template (two Reviewer workers and one Reviewer) in `<profile>/councils` or `.visor/councils`.
- Visor validates the file before saving and disables Save on errors. Removing the `bestOfN` block from a Pi prompt turns it back into an ordinary prompt, which Visor blocks on save.
- **Rename** updates the `@council:` name and **Delete** removes the file; on symlinks, both affect only the link.
- Project tabs list project councils before global ones, with **Replaced** and **Replaces** badges when names collide. See [where Visor finds them](/docs/using/councils/#where-visor-finds-them).

If a directory exceeds Visor's scan limit, the list notes it below that directory's entries.

## Paths and ports

![Settings, Projects, with the project list and Add a project, and the visor CLI panel](../../../../assets/screenshots/settings-projects.webp)

| Setting                                            | Used for                                                                                |
| -------------------------------------------------- | --------------------------------------------------------------------------------------- |
| Projects                                           | The repositories chats, tickets and local tasks work in, from anywhere on this computer |
| Agents directory, under Instructions and subagents | Global subagent definitions offered by `@` and listed for `hand_off`                    |
| Ports, under Advanced                              | The range assigned to dev servers                                                       |

Settings, Projects lists your repositories with **Add a project** and shows the worktree provider from the [`visor` CLI](/docs/settings/cli/#what-it-offers-visor). Worktrees default to a sibling directory such as `~/development/site.worktrees` for `~/development/site`. To override a project's worktree directory, click the pencil beside it (**Edit…** in the Mac app). The web app also sets the project's workflow there. See [projects and worktrees](/docs/using/projects-and-worktrees/).

**Clone directory**, below the project list, sets where this instance clones missing repositories for runs sent by linked instances. It's empty by default, which refuses incoming clones. See [the clone directory](/docs/using/orchestration/#the-clone-directory).

Settings, Jira maps each Jira project key to its repositories and workflow. See [Jira](/docs/connect/jira/#intake).

Agents directory lives on the All projects tab of Instructions and subagents (Skills directory lives on Tools, skills and MCP). It defaults to `~/.pi/agent/agents`, or `agents` under `PI_CODING_AGENT_DIR`, and takes effect without restarting. Visor also reads `<profile>/agents`, `.visor/agents` and `.pi/agents`, with project definitions overriding global ones. See [subagents](/docs/using/subagents/#where-definitions-come-from).

Project, directory and port range changes apply immediately to new tasks. Network, browser and Jira intake changes require a restart. After you save one, Settings says so until the backend restarts. The Mac and iPhone apps show the notice without a restart button. In the Mac app, choose **Restart Backend** from the Visor menu.

## Workflow

Settings, Workflow sets **Default mode for new tasks** to Manual (pause after each stage) or Auto (continue until Visor needs you). With a Jira token configured, it also has **Start assigned Jira tickets automatically** and, while that's on, the **Check Jira every** polling interval. **Pause automatic runs** skips scheduled crons and heartbeat checks, and **Daily spend cap for automatic runs** skips them until tomorrow once they've spent that much. See [how Visor works](/docs/getting-started/how-visor-works/).

### Chat cleanup

Settings, Workflow sets how long Visor retains chats before deleting them. **Keep bot chats** covers non-project chats (cron runs, Discord DMs, voice chats) and defaults to 2 days after the last message. **Keep project chats** defaults to 30 days. Set either to `0` to keep chats indefinitely. Settings, Storage has **Keep screenshots**, which removes older pictures and keeps the chat.

Cleanup runs hourly and never removes tickets, local tasks, or chats that are:

- Pinned, running, waiting for your reply or blocked.
- Using a worktree with uncommitted changes.
- Snoozed until they wake.
- Linked from a todo, calendar event or agent schedule.

## Workflow stages

Settings, Workflow stages configures the ordered stages for tickets and coding tasks. Visor ships three workflows: **Default** (Research through Babysit), **Research only** (one read-only Research stage) and **Quick fix** (Fix, Check and Publish, for a small change). If you've changed the workflows beside Default, yours stay as they are and Quick fix isn't added. Choose **Save workflow** to apply changes.

### Workflows

Select a workflow from the top bar to edit its stages:

- **New workflow** creates a workflow copied from Default's stages.
- **Duplicate** copies the selected workflow.
- **Rename** changes the name without changing the ID, so existing references stay intact.
- **Remove** deletes the workflow after confirmation, reassigning its projects, Jira keys and work to Default. Default can't be renamed or removed; Research only and Quick fix can.

**Save workflow** saves all workflows at once. Visor supports up to 10 custom workflows beside Default, sharing a combined limit of about 24,000 characters. In the web app, you can't edit workflows while another Settings section has unsaved changes.

Jira tickets follow their project key's workflow in [Settings, Jira](/docs/connect/jira/#intake), local tasks and project chats follow [Edit project](/docs/using/projects-and-worktrees/#a-projects-workflow), and everything else uses Default. Conversations can also pick one inline with `@workflow:` ([workflows](/docs/using/conversations/#workflows)).

### Stages

The canvas shows stages in order, with tags for their rules: **Off**, **Read-only**, **Can skip**, **Approval**, **Needs PR**, **Jira**, **Council** and the check count. **Worktree** tags the first writable stage, and the next ones while those before can be skipped. In the web app, narrow windows switch to a vertical list (and phones open stages in a sheet). The Mac app's canvas scrolls sideways instead.

![Settings, Workflow stages in the web app: Default, Research only and Quick fix at the top, and Default's eight stages from Research to Babysit on the canvas with their tags, the dashed way around Reproduce, Add stage at the end, and Tidy up and Fit to view above](../../../../assets/screenshots/settings-stages.webp)

On the canvas:

- Drag a stage's right handle onto another stage to change order.
- Drag its top handle onto an earlier writable stage to allow returning there. To remove a return, press Delete on its arc in the web app, or turn the stage off under **Can go back to** in the Mac app, where Delete removes the picked stage.
- Drag stages to reposition them. **Tidy up** puts them back in line. In the web app, **Fit to view** zooms until every stage shows.

All changes are also available in the stage form.

Each stage configures:

- **Name.** Display name shown across Visor.
- **What the agent is told.** Markdown instructions for the stage. Name custom skills and any [add-on skill](/docs/install/first-launch/#7-skills) after the bundled skill it extends.
- **Commands that check the work.** Up to 20 shell commands (one per line, max 500 characters each) named to the agent.
- **Run this stage.** Turn off to skip the stage without deleting it.
- **Read-only.** Blocks file edits, mutating commands, worktree creation and starting chats.
- **The first stage can leave it out.** Allows the first stage to skip this stage when unneeded (for example, Reproduce).
- **Wait for approval in Auto.** Pauses for your approval before starting this stage even in Auto mode.
- **Needs a pull request to finish.** Requires a linked PR before the stage can complete (used by Publish).
- **Jira tickets can move here.** Allows transitioning the Jira ticket during this stage (Publish and Babysit by default).
- **Council.** Assigns a [council](/docs/using/councils/#a-council-on-a-workflow-stage) to propose on entry (or start automatically in Auto). Unavailable on split lane Split and Run stages. If a project lacks the named council, the agent runs the stage alone.
- **Can go back to.** Earlier writable stages the agent may return to for rework. Stacked pull request parts restart at the earliest selected stage.
- **Move earlier**, **Move later**, **Duplicate** and **Remove.** Reorder, copy or delete the stage.

**Pull requests and Jira** settings apply globally across all workflows. **Open pull requests as drafts** creates draft PRs, and **Statuses tickets can move to** restricts allowed Jira transitions (pick from board chips or type a name; empty allows any). On their own, agents only transition tickets; any other Jira change needs you to allow the command they ask to run.

Edits apply to tasks that haven't finished their first stage. Tasks past the first stage keep their planned stages (skipping any deleted stage) while picking up updated names, instructions and rules. Every workflow requires at least one enabled stage, the first enabled stage can't be skippable, and agents never merge, deploy or push the default branch.

Use **Import workflow file** and **Export workflow file** (**Import…** and **Export…** in the Mac app) to share workflows as JSON (importing onto Default also updates global PR and Jira rules). **Use the default workflow**, **Use the shipped Research only** and **Use the shipped Quick fix** restore built-in defaults as unsaved drafts.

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

Stage IDs use lowercase letters, digits and hyphens, starting with a letter, up to 40 characters. Added stages receive permanent IDs (like `stage-k3x9q2ab`) that are never reused, keeping in-flight tasks aligned across renames and deletions.

### The split lane

With [Orchestrator](#orchestrator) enabled, workflows gain a split lane for tasks that [split into runs](/docs/using/orchestration/). Writable workflows insert Split, Run and Combine before the first stage that can return (Validate in Default); read-only workflows append Split, Run and Report at the end.

After the first stage, the workflow forks into **Do it here** (normal execution) and **Split it** (the split lane), rejoining afterward. Lane stages move only within the lane and can't be duplicated or removed; turn Split off to prevent splitting. Stages after the lane can return to Run and Combine.

Each lane stage has a **What this stage does** role:

- **Waits for Start.** Proposes the split plan and pauses until you press Start.
- **Starts runs.** Launches one run per line and waits for all runs to hand back.
- **The work itself.** Standard stage such as Combine or Report.

A lane requires one **Waits for Start** stage followed by one **Starts runs** stage. On **Starts runs**, **A run hands back after** picks the last stage each run does before returning its branch. It starts at **The last stage it stands in for**, which is Validate in Default, and is always before any PR or Jira stage. Runs started from chats use this stop point even with Orchestrator off. See [runs from a chat](/docs/using/orchestration/#runs-from-a-chat).

Enabling Orchestrator shows the default lane without marking the workflow dirty until you save. Disabling it hides saved lanes without deleting them.

## Orchestrator

The **Orchestrator** switch in Settings, Advanced enables the [split lane](#the-split-lane) for tickets and local tasks. It's off by default and saves immediately. Chats can start runs whether this switch is on or off. See [splitting work](/docs/using/orchestration/).

## Models

![Settings, Models in the web app, with the Default model picker, Thinking, Fast mode, Keep conversations cached for, Summarize long chats early, Custom model IDs and the top of Models in the picker](../../../../assets/screenshots/settings-models.webp)

Settings, Models configures the default model, thinking level, fast mode, provider cache duration and whether [long chats are summarized early](/docs/connect/models/#choose-a-default-model). **Models in the picker** controls which models appear per provider. In the Mac app, **Commit messages** sets the model that writes Visor's commit messages. See [favorites and models in the picker](/docs/connect/models/#favorites-and-models-in-the-picker) and [model providers](/docs/connect/models/).

## GitHub

![Settings, GitHub in the web app, where Repositories is set to All, Only mine or Only my organizations'](../../../../assets/screenshots/settings-github.webp)

Settings, GitHub filters which pull requests and workflow runs appear on this instance: **All**, **Only mine** or **Only my organizations'**. This setting stays local to the instance and doesn't restrict Visor's own `gh` calls. See [GitHub](/docs/connect/github/).

## Jira

Settings, Jira connects Jira, shows the site and account, and has the **Default board** for devices without a local selection. **Project keys Visor links** lists each key's projects and workflow. **Refresh boards** and the column-to-stage workflow mapping are here too. See [Jira](/docs/connect/jira/#settings-jira).

## Project appearance

Open **Edit project** from a project's menu to set its display name, theme palette bar color and icon. Automatic icons scan the project's ICO, PNG, GIF, WebP and JPEG favicons (preferring root files over nested directories) and fall back to Directory if missing, invalid, oversized or SVG-only. You can also pick Directory, Code, Globe, Terminal or Book manually.

Appearance stays local to this instance. Changing a display name doesn't rename the repository directory or affect its Git identity, chats or pins.

## New versions

Visor asks GitHub for its latest release when it starts and once a day, and says when a newer one is out. The web and Mac apps tell you once per version, in a message that stays until you close it. **What's new** in it opens the release notes, and **Update** installs the new version. If this Visor is linked with others, the button is **Update all** ([update linked instances](/docs/settings/instances/#update-all-instances)). After that you find the same in Settings, Advanced. The Mac app's **About Visor** and `visor durable status` name the new version too. Visor installs nothing until you press the button.

What **Update** does depends on how you installed Visor:

| Installed from                                | What happens                                                                                          |
| --------------------------------------------- | ----------------------------------------------------------------------------------------------------- |
| Homebrew, the Mac app or the terminal version | Visor runs `brew upgrade` for its own cask.                                                           |
| A `Visor-Terminal` file                       | Visor downloads the new file, checks its SHA-256 and replaces its folder.                             |
| Windows (WSL)                                 | The Windows app downloads the new version, checks its SHA-256, closes, installs it and opens again.   |
| A Linux package                               | There's no **Update** button, because installing takes your password. Visor shows the command to run. |
| The Mac app's DMG, or your own build          | There's no **Update** button. Download the new DMG, or build again.                                   |

Visor downloads and checks the new version while it keeps running. Then it stops the way a restart does, so your conversations carry on afterwards, and starts as the new version. On Windows, the installer still has to get the app itself, about 50 MB, after Visor closed. When something goes wrong on the way, the old version stays and Settings says why.

After an update the Mac app's window is still the old version. Visor asks you to press **Reopen Visor**. Do the same with an open `visor` in a terminal by quitting and starting it.

The request goes to `api.github.com` without a sign-in and says only that it comes from Visor. Like any request, it shows GitHub your IP address. When GitHub doesn't answer, Visor says nothing and asks again the next day.

To stop it, turn off **Say when a new version is out** in Settings, Advanced. It's on by default and applies to this instance alone. A Visor run from a checkout or inside a VM never asks.

## Error reports

Visor can send crash and error reports to Sentry (sentry.io). Reporting is off by default; nothing loads or leaves your computer until you enable **Send error reports** (saves immediately). It's in Settings, Advanced in the web app and Settings, Error reports in the Mac and iPhone apps.

Reports include:

- **Errors.** The error message, capped at 200 characters, and the stack trace of Visor's own code, without local directories or URLs. Also the Visor version and build, OS and browser. Visor strips filenames, paths, links, IP addresses, host names, email addresses, ticket keys, quoted text and secret-like strings from the message.
- **Agent run stats (backend).** Model, provider, duration, pass/fail and tool durations/outcomes. MCP tools are reported only as `"mcp"`. Only runs started after enabling reports are counted.

Reports never include code, file contents, prompts, chat messages, tool arguments or results, token counts or file paths. They never say who you are, which screens you open or what you click. They also leave out IP addresses, hostnames, session recordings, screenshots, HTTP requests, breadcrumbs, and the device's name, model or language.

These report when enabled:

- **Backend.** Uncaught errors, failed requests, Pi Durable failures (with model and provider), error-level logs and run stats.
- **Web app.** Uncaught errors, page errors and unexpected failed requests.
- **Mac and iPhone apps.** Crashes, server-error responses and other failures the app records, such as a live connection that keeps failing, a Keychain error or a reply it can't read. The app keeps no copy of the setting. It starts reporting only once your Visor server says reports are on, and stops whenever it can't reach the server. A crash before that answer goes unreported.

Toggling the switch on one client updates the others the next time they open.

### Turning reports off from the environment

Setting `DO_NOT_TRACK` or `DISABLE_ERROR_REPORTING` to anything other than empty, `0` or `false` (for example `export DO_NOT_TRACK=1` in `~/.zshrc`) disables reporting regardless of the switch, showing it off and disabled in Settings.

The backend reads these variables on startup, so restart it after you add one. In the web-based Mac app, choose **Restart Backend…** from the Visor Web menu, since an ordinary start uses [the environment from the last launch](/docs/settings/desktop/#your-shell-environment).

Source builds include no Sentry DSN, so reporting shows as unavailable. Set `VISOR_SENTRY_DSN_SERVER`, `VISOR_SENTRY_DSN_WEB`, `VISOR_SENTRY_DSN_IOS` and `VISOR_SENTRY_DSN_MAC` to send reports to your own Sentry project or override release defaults.
