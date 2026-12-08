---
title: Sidebar and Needs you
description: Home, Needs you, handoffs, pinning, snoozing, archiving, search and layout.
---

## Home

![Home, with the greeting, the Needs you, Today and Todos cards above the composer, and the Needs you list in the sidebar](../../../../assets/screenshots/needs-you.webp)

New chats outside a project open on Home. Above the cards, Home shows a greeting, current weather from Home Assistant's first `weather.*` entity polled every 10 minutes, and a summary of items needing you plus your next meeting. Empty header lines collapse.

Home lays cards onto a 12-column grid up to 1200px wide with 46px rows, stacking vertically below 752px. Default cards are Needs you, Today, and Todos; use [Customize Home](#customize-home) to change them:

- **Needs you.** Sidebar Needs you rows scaled to card height, with inline approvals and **All** to view the rest.
- **Today.** Remaining today events and up to two crons finished today, scaled to card height.
- **Todos.** Open todos scaled to card height with due dates, checkboxes, and an inline input to add new ones.
- **Working.** Active local and linked-instance chats and tickets, followed by upcoming scheduled crons.
- **Weather.** Current, hourly, or daily forecast from Home Assistant's first `weather.*` entity.
- **Clock.** Current time and date.
- **Server.** Status for one Beszel system.
- **Busiest containers.** Top containers across your servers.

Turning off Calendar or Todos in [Settings, Sidebar](/docs/settings/settings/#sidebar) hides its card.

### Customize Home

Click the pencil icon on Home to open **Customize Home**. Changes save immediately and sync across devices.

- Add cards by clicking or dragging from the catalog; card types can appear more than once.
- Drag cards to reposition, shifting overlapping cards down, drag corners or use the panel to resize, or use the keyboard with arrow keys to move, Shift+arrow to resize, and Delete to remove.
- **Reset** restores Needs you, Today, and Todos; removals, reorders, and resets offer **Undo**.

On phones, reordering the stacked list updates the desktop layout to match. The phone composer stays on one row with model, effort, context-usage, and quota rings above it, and hides when you type into a card field like a new todo.

## Organize the sidebar

Desktop shows a 60px icon rail beside a collapsible work list. Code, expanded diffs, PR files and checks, terminals, and artifacts keep the rail; only full-screen conversations hide it. Phones use one scrollable drawer.

**Needs you** stays pinned above route-specific lists across every view, remembers its collapsed state, and ignores route search and filters. It displays up to 7 rows with **Show more** in this order:

1. Upcoming event and due todo [reminders](/docs/using/planning/#reminders-in-needs-you).
2. Agent rows waiting on you or finished.
3. Model fallbacks and [Beszel](/docs/connect/beszel/) server alerts for down servers or disks over 90% full.
4. [Jira handoffs, your PRs and review requests](#handoffs-prs-and-reviews).

Any non-agent row can be [dismissed](#dismiss-a-row). Below Needs you sit Working, Pinned, Recent chats, Projects or Tickets and Assigned, and Snoozed. Conversations appear in one list only, except project chats in Needs you or Working also remain visible under their project. Folded projects count running chats beside their name.

In Jira, **My tickets** lists active board tickets not already in Needs you; searching or filtering includes Needs you and completed tickets. In GitHub, PRs and review requests group by repository and similarly exclude Needs you items unless filtered or open.

### Handoffs, PRs and reviews

Needs you reads live GitHub and Jira state when connected. Clicking a row opens its Jira issue or PR to check fresh data; Visor never moves tickets or merges PRs automatically.

| Row                             | When                                                                                                           |
| ------------------------------- | -------------------------------------------------------------------------------------------------------------- |
| Merge PR                        | Ticket passed QA, is assigned to you, and all linked PRs are approved, passing checks, and mergeable           |
| Unblock merge                   | Ticket passed QA and is assigned to you, but a linked PR is draft, failing checks, conflicting, or unapproved  |
| Fix checks or Resolve conflicts | One of your PRs has failing checks or merge conflicts                                                          |
| Check PRs                       | Ticket passed QA and is assigned to you, but GitHub checks or conflicts are unsettled or no open PR matches it |
| Address review feedback         | One of your PRs has changes requested                                                                          |
| Move to QA                      | Ticket is in Review and all linked PRs are approved without drafts, failures, or conflicts                     |
| Review PR                       | Your review was requested on an open, ready, unapproved PR                                                     |

Only active tickets generate handoffs. Linked PRs match the ticket key in branch or title, plus stacked PRs unless named for another ticket. Standalone PRs prompt to merge once approved, passing checks, and mergeable, while ticket-linked PRs defer to Jira board status.

Each ticket gets one row, preserving any existing agent row and folding PR alerts into it. Rows sort by ready-to-merge, blocked or failing, feedback, then reviews, oldest first within each group.

### Rows from linked instances

Each [linked instance](/docs/settings/instances/) shares its reminders, handoffs, PRs, reviews, model fallbacks, and server alerts, badged with its instance name. Duplicate Jira issues or PRs appear once using the local instance's entry, and instances never re-share rows received from a third instance. Unreachable instances' rows disappear until they reconnect.

Dismissals, **Undo**, and **Restore** sync across linked instances, sharing hides for duplicate Jira and PR items when both use the same default Jira board. Check off remote todos on their owning instance.

### Dismiss a row

Open a non-agent row's context menu via right-click, long-press, Shift+F10, or the menu key for two options:

| Choice                 | Hides                                         | Returns                                               |
| ---------------------- | --------------------------------------------- | ----------------------------------------------------- |
| **Dismiss**            | One occurrence of an event                    | Next occurrence                                       |
|                        | A due todo                                    | Tomorrow if still due, or when due time changes       |
|                        | A ticket, PR, or review row                   | When its action, linked PRs, or failure state changes |
|                        | A down server or full disk                    | When it clears and recurs, or Visor restarts          |
| **Don't suggest this** | One action on a ticket or PR, like Move to QA | When the item needs a different action                |
|                        | An event series or todo                       | Only when restored                                    |

Use **Show dismissed** at the bottom of Needs you to view and **Restore** hidden rows. Dismissals drop items from Needs you counts and return hidden PRs to the GitHub list.

Dismissals persist on the backend across devices. The originating instance clears expired dismissals once the underlying item leaves, after a one-hour grace window while all linked instances answer. Event series rules stay until manually restored, and restores are remembered for 90 days. The `visor` CLI Home view reads GitHub and Jira directly and ignores dismissals.

### Read finished answers

Finished conversations stay in Needs you until the latest answer renders in a visible, focused pane; prefetching and background tabs do not clear them. Viewing an approval or blocker never clears it.

Replies delivered directly to [Home Assistant](/docs/using/voice/#home-assistant-voice) or [Discord](/docs/connect/discord/) skip Needs you and push notifications unless delivery fails, such as a Discord error, Home Assistant timeout, or restart mid-request, or Visor posts unprompted. Chats tied to a Discord DM or thread suppress notifications while Discord is connected. Crons and the heartbeat still appear in Needs you even when they also post to Discord.

### Answer what Visor asked

Conversations ending in a question or suggested replies show as **Asked you** in Needs you until you send a message. Viewing alone does not clear them, though suggested replies also clear on any subsequent message like a subagent report. Notifications display the question or options. Linked rows must be opened on their owning instance to clear viewed state.

### Chats on other instances

A chat [started on another instance](/docs/using/conversations/#carry-on-a-chat-on-another-instance) stays out of Needs you on both instances and sends no notifications of its own:

- **Finished.** Reports back to the asking conversation, which enters Needs you only if you are viewing something else.
- **Waiting on you.** Shows on the asking conversation's row naming the remote instance and opens directly to the remote chat. Clears once the next report settles.
- **On its own instance.** Listed in the sidebar badged with its origin conversation; linked instances show it only while running.

### Runs

A [split](/docs/using/orchestration/)'s runs fold under their orchestrator's row behind a count pill that excludes archived runs. Runs auto-expand when one is waiting or open, and follow in start order with status, provider mark, and when linked an instance [badge](/docs/settings/instances/#name-and-switch-instances). Search returns the orchestrator instead of its runs, and bulk selection skips remote runs.

Runs never appear in Needs you or notify on their own. Instead, the orchestrator shows which run is waiting, updates its stage bar, and notifies once per new wait. A proposed split waiting for Start also keeps its conversation in Needs you.

### Pin, remove or snooze

Use a row's right-click menu or a project's menu to pin, remove, or snooze items. Pinned chats stay above the main list while keeping Needs you, Working, or Snoozed placement, and are exempt from automatic cleanup. Pinned projects sort first, in the [order you give them](/docs/using/projects-and-worktrees/#project-order).

**Snooze** hides a chat or ticket for 1 hour, 4 hours, next workday at 9:00 AM skipping weekends, next week on Monday at 9:00 AM, or a custom time. Snoozed items move into a collapsible Snoozed section with **Unsnooze**. Snoozing does not pause agents, change stages, or mark replies read. New blockers or approvals wake snoozed items early. Snoozes belong to the owning instance.

### Rename a chat

Right-click a chat, long-press on phone, open **More -> Rename**, or run **Rename chat** from the command palette with ⌘P or Space `:`. Names trim to 120 characters and update across the sidebar, search, header, and linked instances without changing sort order. Jira tickets and local tasks keep their source titles. Rename linked chats on their owning instance.

### Archive

Archive conversations from the context menu, **More**, or Space `a` in Vim mode, including bulk selections. Archived items leave all active sections, stop notifying, disappear from linked instances, and move to the collapsible **Archived** section at the bottom, loading 50 per click of **Show more**. Search still finds them. Unarchive via menus, Space `a`, or any new reply, error, approval, or blocker.

Visor auto-archives finished work once per trigger, skipping pinned items, active turns, unread answers, errors, and open decisions:

- Jira-linked conversations whose board-listed ticket reaches Merged, Done, or Stopped, waiting until all board-listed linked tickets reach a terminal status.
- Ticketless chats whose pull request merges on GitHub.
- Clean [cron runs](/docs/using/bot/#schedule-a-cron).

Visor checks Jira tickets and pull requests from an open browser or desktop window, with the Jira view on for tickets and the GitHub view on for pull requests (see [Settings, Sidebar](/docs/settings/settings/#sidebar)). Until such a window opens, those chats stay where they are.

Archiving does not delete chats; [chat cleanup](/docs/settings/settings/#chat-cleanup) handles retention normally.

## Search conversations

Click **Search conversations** below Needs you to filter local tickets and chats by title, key, linked ticket, project name or path, or branch, plus up to 50 matching archived chats. The [command palette](/docs/using/conversations/) matches the same fields. Search does not index message bodies or remote instances.

On Jira, the same bar searches and filters board tickets. Clicking a ticket opens its Jira page; only the play button starts work. The filter button groups options into Statuses, Sources, and Linked using OR within a section and AND across sections, hiding filters that would match everything or nothing. See [addresses and saved filters](/docs/using/github-and-jira/#addresses-and-saved-filters).

## Adjust layout

Set row density to **Compact** or **Comfortable** in **Settings, Appearance**. Density and dragged sidebar and details widths sync across linked instances via the leader, where the latest change wins; collapsed sections stay per-browser.

Drag dividers or use keyboard resize shortcuts in **Settings, Keyboard** to resize navigation and details independently. Narrow viewports shrink sidebars temporarily while keeping saved widths. Focus mode hides sidebars until toggled; when headers hide the title, links, or stages in focus mode or on phones, the details panel displays them.

Overflowing conversation toolbar controls move into **More**. Phones use swipe-dismissible bottom sheets for menus and pickers, while desktop uses anchored popovers.
