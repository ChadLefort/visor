---
title: Jira
description: Connect Jira with an API token, pick your board, map its columns to Visor's stages, and how ticket keys link.
---

Visor connects to Jira Cloud with your email and an API token. You don't need a Jira command-line tool. Chats, projects and todos work without Jira. The pictures here show the web app.

## Connect

You can do this in setup's Jira step, or later in Settings, **Jira**, in the web, Mac and iPhone apps. The terminal app asks for it in setup.

1. Create a token at [id.atlassian.com, API tokens](https://id.atlassian.com/manage-profile/security/api-tokens). **Create a token** in the form opens that page.
2. Enter your **Jira address** (such as `your-team.atlassian.net`), the **Email** you sign in to Jira with, and the **API token**.
3. Press **Connect**. Visor signs in to Jira to check them, and saves them only if Jira accepts.

![Setup's Jira step with the Jira address, Email and API token fields and the Connect button](../../../../assets/screenshots/setup-jira-connect.webp)

Visor keeps the token in its own database on the computer that runs the backend, and sends it only to that Jira address. No app shows it again.

If you used the `jira` command-line tool with an earlier Visor, the form starts with the address and email from its settings. Paste an API token to finish. Visor no longer reads `JIRA_API_TOKEN` from your shell.

To use another account or a new token, press **Change** in Settings, Jira. If the token stopped working, the form is already open there. With only the terminal app, [run setup again](/docs/install/first-launch/#run-setup-again). You can leave the token empty while the address and email stay the same. **Disconnect** makes Visor forget the login. Your boards, stages and linked projects stay for when you connect again. Connecting to a different Jira address clears the boards and their stages, so pick a board again. After you change address or account, tickets already in progress don't start on their own, only ones that come later.

## Pick your board

Visor follows one Jira board at a time. Click the board name beside **Jira** at the top of the Jira page to switch. On iPhone, open the **Filter** menu and choose **Switch board**.

- **Recent** lists up to three boards in the web app: the ones you picked last on this device, then the default board. The Mac and iPhone apps have **Saved** instead, with every board opened on this Visor.
- Below that, every accessible board is grouped by project.
- **Find a board** filters by name or project. With Vim on, press `Esc` for normal mode, `Ctrl+J` to move down and `Ctrl+K` to move up.
- **Set as default** makes a board the default. In the web app, hover or arrow to its row. In the Mac app, right-click the row. On iPhone, swipe the row left.

![The Jira page with its board list open under TEST Sprint board: Recent, then the Test Chambers, Repulsion Gel and Core Systems projects with their boards, Find a board at the top, and TEST Sprint board checked and marked Default](../../../../assets/screenshots/jira-boards.webp)

Each device remembers its own board and opens the default board until you pick one. On a phone, the list opens as a bottom sheet.

Visor refreshes a board's columns each time you open it while keeping your status mappings. First-time opens get automatic stage guesses that you can adjust under [Map the workflow](#map-the-workflow).

A board's backlog is hidden until you turn it on. In the web app, click the **Backlog** chip in the toolbar, which counts the tickets it hides. In the Mac app, it's **Backlog** under **Filter**. On iPhone, it's **Show the backlog** in the **Filter** menu. Each device remembers your choice, for each board in the web app and for all boards at once in the Mac and iPhone apps. Visor uses Jira's Kanban backlog if present, otherwise a first column named Backlog or a first To do column followed by another To do column. Search, Needs you, My tickets and intake still include backlog tickets.

## Settings, Jira

Under Settings, Work, **Jira**:

- **Connection** shows the **Site**, your account and whether it's **Connected**, with **Change** and **Disconnect**.
- **Default board** is what devices open first and what Intake and Needs you follow. Before you pick one, Visor uses a built-in `PROJ` board (To Do, In Progress, In Review, Done). Changing it saves immediately, so save or discard other edits first.
- **Project keys Visor links** lists project keys recognized from the default board and any board you have opened.
- **Refresh boards** reloads the board list and every saved board's columns from Jira, keeping cached columns if a board fails to load. Save or discard unsaved changes before refreshing.

![Settings, Jira, with the site and Chell Johnson's account Connected, TEST Sprint board as the Default board, the project keys TEST, GEL and CORE, and Refresh boards](../../../../assets/screenshots/settings-jira.webp)

If the default board has an unmapped column, a banner offers **Map it** to jump directly to mapping.

The iPhone app has the same settings under Settings, Work, **Jira**. The connection also shows in the iPhone app's Settings, **Connectors**, so you can tell an empty board from a login that stopped working. Open **Jira** there for the reason when it's **Not connected**.

## Map the workflow

**Workflow for** displays Visor's stages as lanes holding your Jira statuses. Use **Board to map** to edit another opened board without making it the default. Drag a status to move it, or use its `...` menu, which the Mac app shows when you point at the status. In the web app, `Tab`, `Enter` and `Esc` work too. On a phone, tap the status, or **Move** beside it in the iPhone app. Statuses from split columns display their column name.

![Workflow for TEST Sprint board: To Do and Solutioning in To do, In Progress in Building, Code Review and Ready for QA in In review, the QA column's In QA in Testing and QA Passed in QA passed, Ready to Release in Merged, and Done and Won't Do in Ignored](../../../../assets/screenshots/settings-jira-workflow.webp)

| Lane      | Meaning in Visor                                                 |
| --------- | ---------------------------------------------------------------- |
| To do     | Not started.                                                     |
| Building  | Active work. Jira intake starts tickets from these statuses.     |
| In review | PR open. Needs you prompts you to move the ticket once approved. |
| Testing   | In QA.                                                           |
| QA passed | QA approved. Needs you prompts you to merge.                     |
| Merged    | Waiting to deploy.                                               |
| Done      | Finished (optional).                                             |
| Stopped   | Won't be done (optional).                                        |
| Ignored   | Hidden from Visor's board, sidebar and Needs you.                |

Merged, Done and Stopped close the ticket and remove it from My tickets. Its chat [archives](#stages-and-statuses). Empty optional lanes show **Not used**.

Mappings bind to **Jira status IDs**, so renaming columns, moving statuses between columns, or renaming a status preserves lanes (only the built-in placeholder `PROJ` board matches by status name). Visor flags two issues:

- **Not mapped** holds new statuses. Their tickets appear on the board, but Visor does not act on them until mapped.
- **Needs a status** marks an empty Building lane, because intake starts tickets from it. It also marks any other lane whose statuses have all left the board.

Choose **Save changes** when done.

## Intake

- **Automatic starts.** Under Settings, Workflow, **Start assigned Jira tickets automatically** starts assigned tickets in the default board's Building statuses (skipping sub-tasks and epics, which you can start manually). Turning it on asks first, then shows **Check Jira every**, the polling interval in seconds, which you save with **Save changes**. Changing either requires a restart. In the iPhone app's Settings, Workflow, the switch is **Start assigned tickets automatically** and the interval is in minutes. A restart notice shows after you save either.
- **Assigned list.** The sidebar's **Assigned** section lists unstarted tickets assigned to you in the default board's Building statuses after a refresh or poll. In the iPhone app, Work shows the same list under **Assigned**, below your projects, while you aren't searching or filtering. Pull to refresh it. Change where it runs if you want, then tap **Start** to open the new ticket's chat. Tap a ticket to open its Jira page.
- **Linked projects.** Under Settings, Jira, **Project keys Visor links**, use **Project** beside a key to link repositories. Tickets start in the first linked project. When multiple projects are linked, the agent reads the ticket and switches to the right project before creating a worktree, or you can switch manually. Keys without a linked project do not start tickets.
- **Per-key workflow.** **Workflow** beside each key selects the [workflow](/docs/settings/settings/#workflows) its tickets follow (defaulting to **Default**), overriding any project workflow. Deleting a workflow resets its keys to Default.

## How tickets link

Visor links a ticket from a branch name first, then a PR title. The key must belong to a project in **Project keys Visor links**, written in uppercase (such as `TEST-412`), or lowercase at the start of a branch after an optional prefix like `chell/`. Before linking a chat or worktree, Visor verifies the issue exists in Jira and skips linking if Jira is unreachable. With `TEST`, `GEL` and `CORE` linked:

| Branch or title                                | Result                                           |
| ---------------------------------------------- | ------------------------------------------------ |
| Branch `TEST-412-fix-checkout`                 | Links `TEST-412`                                 |
| Title `TEST-398: Cache thumbnails at the edge` | Links `TEST-398`                                 |
| Branch `gel-77-offline-cart`                   | Links `GEL-77`                                   |
| Title `Handle ISO-8601 dates in the export`    | No link. `ISO` is not a linked project.          |
| Branch `release/TEST-2026-11`                  | No link if `TEST-2026` does not exist in Jira.   |
| Branch `fix-flaky-test-3`                      | No link. Lowercase keys only match at the start. |
| Branch `fix-typo-in-footer`                    | No key                                           |

## Stages and statuses

Visor's default stages (Research, Branch, Reproduce, Implement, Validate, Review, Publish, Babysit) are separate from Jira statuses.

- **What agents can do.** Agents read tickets and search Jira with Visor's `jira` tool. On their own they can only move the ticket they're working on (by default at Publish and Babysit once a PR is open), not one they linked to the chat themselves, and not from a chat that another agent started. For a comment, an assignee, a new title or description, or a new ticket, the agent asks and you see the change word for word, such as "Comment on TEST-412: The fix is up." **Allow** makes that change once. **Decline** or your own answer leaves Jira alone. Agents can't make other changes, such as deleting a ticket or moving it to another sprint. An agent in a [VM](/docs/using/vms/) can only read and move its own ticket, and tells you about anything else. Sandboxed chats can't use Jira. Configure allowed stages and target statuses in Settings, Workflow stages under **Jira tickets can move here** and **Statuses tickets can move to**. See [workflow stages](/docs/settings/settings/#workflow-stages).
- **Suggestions.** Needs you suggests transitions (such as **Move to** your first Testing status when all PRs on an In review ticket pass and are approved) without moving tickets automatically.
- **Auto-archiving.** A linked chat archives when its ticket reaches Merged, Done, Stopped or a Jira done status on the default board. Multi-ticket chats wait until every listed ticket finishes. Needs you and archiving follow the default board on every device. The check runs on the backend about once a minute while the Jira view is on. See [Archive](/docs/using/sidebar-and-needs-you/#archive).

On a ticket's Jira page, click the status to move the ticket, or the assignee for **Assign to me** and **Unassign**. Comments take `@` mentions. See [GitHub, Jira and usage](/docs/using/github-and-jira/#jira).

## When it fails

| Problem                                     | What to do                                                                                                                                                       |
| ------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Jira isn't connected                        | [Connect it](#connect) in Settings, Jira.                                                                                                                        |
| Jira didn't accept that email and API token | Check that the email is the one you sign in to Jira with, and that the token hasn't expired or been revoked. Atlassian's API tokens expire after a year at most. |
| No Jira answered at that address            | Check the address for typos, and that this computer can reach it.                                                                                                |
| Jira read failed                            | The token may have expired. Press **Change** in Settings, Jira and paste a new one.                                                                              |
| Assigned ticket sync failed                 | Check the connection in Settings, Jira, and confirm the default board's Building statuses exist in Jira.                                                         |
| Jira timed out                              | Jira didn't answer in time. Retry or check whether Jira is reachable.                                                                                            |
| Status transition rejected                  | Your Jira workflow does not allow moving from the ticket's current status.                                                                                       |
| Board columns cannot be mapped              | The board has no readable projects or has a status name containing a double quote.                                                                               |
| Ticket no longer assignable                 | Someone moved or reassigned the ticket. Refresh assigned tickets.                                                                                                |

When automatic starts are on and ticket sync fails, Visor shows the error after **Jira sync:**, at the top of the page in the web app and on Home in the Mac and iPhone apps.
