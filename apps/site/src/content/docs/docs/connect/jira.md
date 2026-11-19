---
title: Jira
description: Sign in to the Jira CLI, give Visor an API token, pick your board, map its columns to Visor's stages, and how ticket keys link.
---

Visor reads Jira through two things you already control: the [Jira CLI](https://github.com/ankitpokhrel/jira-cli) and its sign-in, and a Jira API token in your shell environment. It stores neither. Chats, projects and todos work without Jira.

## Install and sign in to the CLI

On macOS:

```sh
brew install ankitpokhrel/jira-cli/jira-cli
jira init
```

On Linux, download it from [jira-cli's releases](https://github.com/ankitpokhrel/jira-cli/releases), then run `jira init`.

`jira init` asks for your installation type, your Jira site's address (like `https://your-team.atlassian.net`), your login email and an API token. Make the token at [id.atlassian.com/manage-profile/security/api-tokens](https://id.atlassian.com/manage-profile/security/api-tokens). The CLI saves its settings in `~/.config/.jira/.config.yml`, or the file `JIRA_CONFIG_FILE` names.

Check it:

```sh
jira me
```

It should print your email. Setup's Tools step then shows **Jira CLI** as **Ready**.

## Turn on the Jira page

The Jira page, its rows in Needs you and the Jira settings need the API token in the backend's environment too. Add it to your shell profile, like `~/.zshrc`:

```sh
export JIRA_API_TOKEN=your-token
```

Then restart the backend, because it only reads your shell when it starts. In the desktop app, choose **Restart Backend** from the Visor menu, or choose **Stop Visor's backend** in Settings, Background and open Visor again. Quitting and reopening the window isn't enough, since the backend keeps running. From a checkout, run `bun run backend:stop` and `bun run backend:start`. Visor uses the token with the site address and login from the CLI's settings, against Jira's REST API. **Jira** then appears in the rail (⌘7).

![Settings, Workflow, with Default mode for new tasks, Start assigned Jira tickets automatically, Pause automatic runs, the daily spend cap and how long chats are kept](../../../../assets/screenshots/settings-workflow.webp)

## Pick your board

Visor follows one Jira board at a time: its columns, its statuses and the projects whose tickets it shows. The board's name sits beside **Jira** at the top of the Jira page. Click it to switch:

- **Recent** lists the boards you picked on this device, with the default board.
- Below that, every board you can see in Jira, grouped by its project, like **Test Chambers TEST** or **Repulsion Gel GEL**.
- **Find a board** searches them by name or project. With Vim on it's a picker's search, like the palette's. Esc enters normal mode, and `Ctrl+J` goes down to the boards and `Ctrl+K` back up.
- The board you're on has a check mark, and the default board says **Default**. Hover over a row, or move to it with the arrow keys, and **Set as default** appears.

![The Jira page with its board list open under TEST Sprint board: Recent, then the Test Chambers, Repulsion Gel and Core Systems projects with their boards, Find a board at the top, and TEST Sprint board checked and marked Default](../../../../assets/screenshots/jira-boards.webp)

Each device remembers its own pick, so a phone and a desk can follow different boards. A device that hasn't picked one opens the default board. On a phone the list opens as a sheet from the bottom of the screen.

Visor reads the board's columns from Jira again each time you open it, and keeps your mapping. The first time you open a board, Visor guesses a stage for each of its columns. Change the guesses in Settings, Jira, under [Map the workflow](#map-the-workflow).

A board's backlog stays off the Jira page until you show it. **Backlog** in the board's toolbar shows or hides the column. While it's hidden, the chip says how many tickets it hides, counting those the board's filters match. Each device remembers the choice for each board. Visor uses the backlog Jira keeps for a Kanban board. Otherwise it takes a first column named Backlog, or a first column of To do statuses with another To do column after it. Search, Needs you, My tickets and intake still see its tickets.

## Settings, Jira

Settings, Work, **Jira** shows how Visor reaches Jira and which board it follows.

- **Connection** shows the **Site** and the account Visor signs in as, both from the jira CLI's login, and whether it's **Connected**. Change them with `jira init`.
- **Default board** is the board a device opens until it picks its own. Intake and Needs you follow it. Until you pick one, Visor uses a built-in board for a project keyed PROJ, with the statuses a new Jira project starts with: To Do, In Progress, In Review and Done. Changing it saves straight away, so save or discard other changes on the page first.
- **Project keys Visor links** lists the projects whose ticket keys Visor recognizes: those on the default board and on any board you've opened.
- **Refresh boards** reads the list of boards and every saved board's columns from Jira again. The line beside it says when that last happened. If Jira doesn't answer for a board, that board keeps the columns Visor read before, and a notice names it. While the page has unsaved changes, save or discard them before refreshing.

![Settings, Jira, with the site and Chell Johnson's account Connected, TEST Sprint board as the Default board, the project keys TEST, GEL and CORE, and Refresh boards](../../../../assets/screenshots/settings-jira.webp)

When the default board has a column Visor hasn't mapped, a notice says so, with **Map it** to jump to the mapping.

## Map the workflow

**Workflow for** a board shows Visor's stages as lanes, each holding the Jira statuses that mean it. It starts on your default board. Once you've opened other boards on the Jira page, **Board to map** picks which board's columns to map, without making it the default. Drag a status to the lane it belongs in, or open its **…** menu and pick a stage. On a phone, tap a status and pick its stage from the sheet. With the keyboard, Tab to a status, press Enter to pick it up, Tab to a lane and press Enter to drop it, or Esc to put it back.

A status whose column is split across lanes shows its column name on its card.

![Workflow for TEST Sprint board: To Do in To do, In Progress in Building, Code Review and Ready for QA in In review, the QA column's In QA in Testing and QA Passed in QA passed, Ready to Release in Merged, and Done and Won't Do in Ignored](../../../../assets/screenshots/settings-jira-workflow.webp)

| Lane      | What it means to Visor                                                                 |
| --------- | -------------------------------------------------------------------------------------- |
| To do     | Not started yet.                                                                       |
| Building  | The agent starts work here. Jira intake starts your tickets from it.                   |
| In review | The pull request is open. Needs you asks you to move the ticket on once it's approved. |
| Testing   | QA is checking it.                                                                     |
| QA passed | QA signed off. Needs you asks you to merge.                                            |
| Merged    | Waiting to deploy. Agents never merge or deploy.                                       |
| Done      | Finished. Optional.                                                                    |
| Stopped   | Won't be done. Optional.                                                               |
| Ignored   | Hidden from Visor's board, the sidebar and Needs you.                                  |

Merged, Done and Stopped end the ticket. It leaves My tickets and its chat archives. Done and Stopped are optional, so an empty one reads **Not used**.

Visor keeps the mapping by Jira status, so renaming a column or moving a status to another column keeps its lane. Two things get a warning:

- **A new status** waits in **Not mapped**. Its tickets show on the board, but Visor won't act on them until you move it to a lane.
- **A lane Visor needs with nothing in it** is highlighted, like Testing after its column left the board, or an empty Building, which leaves Jira intake nowhere to start tickets.

**Save changes** saves your changes.

## Intake

- Settings, Workflow, **Start assigned Jira tickets automatically**: new tickets assigned to you in the default board's Building statuses start on their own. Sub-tasks and epics never do, because a sub-task is part of its parent's work and an epic holds other work. Start one by hand if you want a run for it. Turning it on asks first, and the switch saves at once. **Check Jira every** sets how often Visor looks, in seconds, and saves with **Save changes**. Changing either needs a restart.
- The sidebar's **Assigned** section lists your unstarted tickets in the default board's Building statuses, after you refresh or after automatic starts check Jira. With none there it says so, naming those statuses, like "No unstarted tickets assigned to you in In Progress. Move one there in Jira, then refresh."
- Settings, Jira, **Project keys Visor links**: each key lists the projects its tickets work in. Choose **Project** beside a key to link another. A ticket starts in its key's first project. When a key links more than one, the ticket's agent reads the ticket and moves it to the project the work belongs in before it makes a worktree. You can change it yourself until then too. A key with no project starts no tickets, and Visor says "Link a project to OPS in Settings under Jira before its tickets can start." Tickets of other keys still start. If you remove a project, its keys' tickets start in their other projects, or wait until you link another.
- **Workflow**, beside each key, picks the [workflow](/docs/settings/settings/#workflows) its tickets follow. It's **Default** until you pick another, and it saves with **Save changes**. A ticket follows its key's workflow, even when its project has its own. Removing a workflow puts its keys back on Default.

## How tickets link

A branch name or pull request title that holds a ticket key links that ticket. Visor looks at the branch first, then the title. The key has to come from one of the projects in **Project keys Visor links**, written in capitals, like `TEST-412`. A branch can also start with a key in lowercase, after an optional prefix like `chell/`. When a chat or worktree links a ticket, Visor first checks that Jira has that issue. If it can't reach Jira, it waits and links nothing. With TEST, GEL and CORE linked:

| Branch or title                                | Result                                            |
| ---------------------------------------------- | ------------------------------------------------- |
| Branch `TEST-412-fix-checkout`                 | Links TEST-412                                    |
| Title `TEST-398: Cache thumbnails at the edge` | Links TEST-398                                    |
| Branch `gel-77-offline-cart`                   | Links GEL-77                                      |
| Title `Handle ISO-8601 dates in the export`    | No link: ISO isn't a linked project               |
| Branch `release/TEST-2026-11`                  | No link when Jira has no TEST-2026                |
| Branch `fix-flaky-test-3`                      | No link: a lowercase key only counts at the start |
| Branch `fix-typo-in-footer`                    | No key                                            |

## Stages and statuses

Visor's stages are its own. By default they're Research, Branch, Reproduce, Implement, Validate, Review, Publish and Babysit. Moving through them doesn't change Jira.

- Agents can only move a ticket's status, by default at Publish and Babysit, once the pull request is up. They never comment on Jira or change anything else. Before Publish, Visor refuses a move with "Jira changes wait for Publish: move the ticket once the pull request is up." In Settings, Workflow stages, **Jira tickets can move here** picks the stages where tickets move, and **Statuses tickets can move to** limits the statuses. See [workflow stages](/docs/settings/settings/#workflow-stages).
- Needs you suggests the next move to you, like **Move to** your first Testing status when a ticket In review has every pull request approved and passing. Visor doesn't move it for you.
- A conversation linked to a ticket archives itself when the ticket reaches a status the default board maps as Merged, Done or Stopped, or one Jira counts as done. A chat linked to several tickets waits for each one the board lists. Needs you and archiving follow the default board on every device, whichever board a device has open.

On a ticket's Jira page you can change its status with **Move to status**, **Assign to me** or **Unassign**, and comment with `@` mentions. See [GitHub, Jira and usage](/docs/using/github-and-jira/#jira).

## When it fails

| Message                                                                                     | What to do                                                                                                                           |
| ------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------ |
| Set JIRA_API_TOKEN to use the Jira view.                                                    | Export `JIRA_API_TOKEN` in your shell profile and restart the backend.                                                               |
| Jira read failed. Check JIRA_API_TOKEN and the jira CLI login.                              | Run `jira me`. Check the token hasn't expired and matches the CLI's login email.                                                     |
| The Jira CLI couldn't read your assigned tickets. Run `jira me` to check it can reach Jira. | Run `jira me`, and `jira init` again if it fails. If it works, check that the default board's Building statuses still exist in Jira. |
| Visor can't find the Jira CLI, jira. Install it and run `jira init`.                        | Install it as in [Install and sign in to the CLI](#install-and-sign-in-to-the-cli), then restart the backend so it finds it.         |
| Jira didn't answer in time.                                                                 | The Jira CLI took more than 30 seconds. Try again, and check that Jira is up if it keeps happening.                                  |
| Jira didn't accept that status change. Check the issue's workflow.                          | The move isn't allowed from the ticket's current status in your Jira workflow.                                                       |
| Visor can't map that board's columns. Check its projects and statuses.                      | The board has no projects Visor can read, or a status name with a double quote.                                                      |
| This ticket is no longer assigned to you in In Progress. Refresh assigned tickets.          | Someone moved or reassigned it. Refresh the list. The message names your Building statuses.                                          |

When automatic starts are on and the Jira CLI can't read your tickets, its message from this table shows after **Jira sync:** at the top of the page.
