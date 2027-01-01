---
title: Sidebar and Needs you
description: Home, Needs you, the Chats and Work views, handoffs, pinning, snoozing, archiving, arranging rows, search and layout.
---

## Home

![Home, with the greeting, the Needs you, Today and Todos cards above the composer, and the Needs you list in the sidebar](../../../../assets/screenshots/needs-you.webp)

In the web app, new chats outside a project open on Home. Above the cards, Home shows a greeting, current weather from Home Assistant's first `weather.*` entity, read at most every 10 minutes, and a summary of items needing you plus your next meeting. Empty header lines collapse.

Home lays cards onto a 12-column grid up to 1200px wide with 46px rows, stacking vertically below 752px. It starts without cards on the Mac and the web, and with Needs you on iPhone. Use [Customize Home](#customize-home) to add the ones you want. On the Mac and the web, a Needs you, Today, Todos or Working card with nothing to show folds to one line:

- **Needs you.** Sidebar Needs you rows scaled to card height, with inline approvals and **All** to view the rest.
- **Today.** Remaining today events and up to two crons finished today, scaled to card height.
- **Todos.** Open todos scaled to card height with due dates, checkboxes, and an inline input to add new ones.
- **Working.** Active local and linked-instance chats and tickets, followed by upcoming scheduled crons. The Mac app's card has only local ones, and linked ones show under Working in its sidebar.
- **Weather.** Current, hourly, or daily forecast from Home Assistant's first `weather.*` entity.
- **Clock.** Current time and date.
- **Server.** Status for one Beszel system.
- **Busiest containers.** Top containers across your servers.

Turning off Calendar or Todos in [Settings, Sidebar](/docs/settings/settings/#sidebar) hides its card.

### Customize Home

Click the pencil icon on Home to open **Customize Home**. On the Mac and the web, an empty Home also has **Add cards** under the greeting, until you add a card or close it. Changes save immediately and sync across devices.

- Add cards by clicking them in the catalog, or by dragging them from it in the web app; card types can appear more than once.
- Drag cards to reposition, shifting overlapping cards down, drag corners or use the panel to resize, or use the keyboard with arrow keys to move, Shift+arrow to resize, and Delete to remove.
- **Usage ring** puts your tightest model limit at the top left or top right of Home, or turns it off. With more than one provider, it shows a ring for each of the three fullest, in that provider's color, fullest on the outside.
- **Reset** brings back the cards Home started with and the ring at the top right. Removals, reorders, and resets offer **Undo** in the web app. In the Mac app, undo them with ⌘Z.
- **Done** at the top right closes the page, and so does Esc in the Mac app.

On phones, reordering the stacked list updates the desktop layout to match. The phone composer stays on one row with model, effort, context-usage, and quota rings above it, and hides when you type into a card field like a new todo.

## Organize the sidebar

Desktop shows a 60px icon rail beside a collapsible work list. Code, expanded diffs, PR files and checks, terminals, and artifacts keep the rail; only full-screen conversations hide it. Phones use one scrollable drawer.

**Needs you** stays pinned above route-specific lists across every view, remembers its collapsed state, and ignores route search and filters. It displays up to 5 rows with **Show more** in this order:

1. Upcoming event and due todo [reminders](/docs/using/planning/#reminders-in-needs-you).
2. Agent rows waiting on you or finished.
3. Model fallbacks and [Beszel](/docs/connect/beszel/) server alerts for down servers or disks over 90% full.
4. [Jira handoffs, your PRs and review requests](#handoffs-prs-and-reviews).

Any non-agent row can be [dismissed](#dismiss-a-row).

This clip clears a list of three. It starts a ticket's Publish stage, asks Visor about a pull request whose checks fail and gets a fix pushed, then answers a chat's question on the iPhone.

<video controls muted playsinline preload="none" width="1920" height="1200" poster="/clips/needs.webp" aria-label="Clearing three things from the Needs you list, two on the Mac and the last on the iPhone">
  <source src="/clips/needs.mp4" type="video/mp4" />
</video>

In Jira, **My tickets** lists active board tickets not already in Needs you; searching or filtering includes Needs you and completed tickets. In GitHub, PRs and review requests group by repository and similarly exclude Needs you items unless filtered or open.

### Chats and Work

The rail has two views for conversations. Tickets, and chats in a project or a chosen directory, belong to **Work**. Chats with no directory belong to **Chats**.

- **Chats** (`/chat`) lists chats started with **No directory**. Below Needs you it shows Working, Pinned, **Chats**, Snoozed and Archived.
- **Work** (`/work`) lists tickets and every chat in a repository or directory. Below Needs you it shows Working, Pinned and **Unsorted**, then the **Projects** heading with **Add a project**, one section per project, **Assigned** Jira tickets, Snoozed and Archived.

The paths are the web app's. No page in the rail has a key of its own until you give it one in **Settings, Keyboard**.

Needs you, Working, Pinned, Snoozed and Archived look the same in both views. A row shows in one place only. While a chat or ticket sits in Needs you, Working, Pinned or Snoozed, it leaves its section, and it comes back to its old spot afterwards.

Unsorted holds tickets with no repository, such as a todo started as a [projectless local task](/docs/using/projects-and-worktrees/#work-in-the-directory-or-a-worktree), and only shows when it has some. Each project's section holds its tickets and chats in one list, under a header with the project's icon and color, a **+** for a new chat in it, and its menu. Ticket rows show their stage, and a folded project counts what waits on you, what's running and what's finished beside its name. A chat in a directory that isn't a project gets a section of its own while it has rows, with no menu.

In the web app, opening Work with nothing selected opens the newest ticket. With no tickets at all it shows a card per project with its chats and tickets, plus **Add a project**. In the Mac app, Work opens as a page with the sidebar's sections. **Search work** is the magnifying glass at the top right, next to the filter button.

### Chats and Work on the iPhone

![The iPhone app's Needs you page, with an approval, a blocked ticket, a question and what's coming up, above the Home, Chats, Work and Terminal tabs](../../../../media/app/needs-one-dark.webp)

The iPhone app has the same two tabs:

- **Chats** shows Needs you, Pinned, Chats and Snoozed, then a section for each linked Visor, then Archived. Snoozed here holds only chats with no project, and Work's Snoozed holds the rest. Another Visor's section shows only when it has chats or can't be reached. After 30 seconds without an answer, as when a laptop sleeps or the phone is away from its network, a section with no chats hides until that Visor answers again. It carries that Visor's badge, and its **+** opens a new chat with `@name` already typed, so sending it starts the chat on that Visor.
- **Work** shows Needs you, Pinned, Unsorted, each project, Assigned and Snoozed. As in Chats, a row waiting on you shows only under Needs you, and finished rows stay in their sections. Empty projects show until you search or filter. Both tabs have search and the filter menu described in [Search conversations](#search-conversations), where **Status** narrows the rows to Needs you, Working or Done.

Tap any section's header to fold it; the phone remembers. [Projects on the iPhone](/docs/using/projects-and-worktrees/#project-appearance) covers the project headers.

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

An instance tells the others the moment what it shares changes, so opening or clearing something on one takes it out of the others' lists right away. If that message gets lost, its rows are read again within 30 seconds.

Selecting another instance's row opens it there. In the Mac app, that goes to the tab that already shows it, or opens a new one beside the tabs you left on that instance.

Dismissals, **Undo**, and **Restore** sync across linked instances. A PR you dismiss on one is hidden on all of them, even if they use different Jira boards. Check off remote todos on their owning instance.

### Dismiss a row

Open a non-agent row's context menu via right-click, long-press, Shift+F10, or the menu key for two options:

| Choice                 | Hides                                         | Returns                                             |
| ---------------------- | --------------------------------------------- | --------------------------------------------------- |
| **Dismiss**            | One occurrence of an event                    | Next occurrence                                     |
|                        | A due todo                                    | Tomorrow if still due, or when due time changes     |
|                        | A ticket, PR, or review row                   | When its action or failure changes, or it gets a PR |
|                        | A down server or full disk                    | When it clears and recurs, or Visor restarts        |
| **Don't suggest this** | One action on a ticket or PR, like Move to QA | When the item needs a different action              |
|                        | An event series or todo                       | Only when restored                                  |

Use **Show dismissed** at the bottom of Needs you to view and **Restore** hidden rows. On the iPhone, the eye button at the top right of Needs you opens them. Dismissals drop items from Needs you counts and return hidden PRs to the GitHub list.

Dismissals persist on the backend across devices. The originating instance clears expired dismissals once the underlying item leaves, after a one-hour grace window while all linked instances answer. Event series rules stay until manually restored, and restores are remembered for 90 days. The `visor` CLI Home view reads GitHub and Jira directly and ignores dismissals.

### Quick peek

On a computer, rest the pointer on a sidebar row to see more of it without opening it. A card beside the sidebar shows the provider and model, what the row asks, its stages, the last answer and its runs. A pull request shows its checks. You can pick an answer, allow a command or write a reply right there.

From the keyboard, press `K` on a highlighted row in Vim mode, or `Space` without Vim. The card then stays open and follows the highlight as you move. `Esc` closes it. Looking at a chat this way doesn't mark it as read.

### Read finished answers

Finished conversations stay in Needs you until the latest answer renders in a visible, focused pane; prefetching and background tabs do not clear them. Viewing an approval or blocker never clears it.

Replies delivered directly to [Home Assistant](/docs/using/voice/#home-assistant-voice) or [Discord](/docs/connect/discord/) skip Needs you and push notifications unless delivery fails, such as a Discord error, Home Assistant timeout, or restart mid-request, or Visor posts unprompted. Chats tied to a Discord DM or thread suppress notifications while Discord is connected. Crons and the heartbeat still appear in Needs you even when they also post to Discord.

### Answer what Visor asked

Conversations ending in a question or suggested replies stay in Needs you until you send a message. The web app marks them **Asked you**, and the Mac and iPhone apps show the question itself. Viewing alone does not clear them, though suggested replies also clear on any later message, like a subagent report. Press the X on the suggested replies card to put them away without answering. The chat leaves Needs you and the replies disappear on every device, and the next replies Visor suggests show as usual. A question Visor is waiting on has no X. Notifications display the question or options. Open linked rows on their owning instance to clear viewed state.

### Chats on other instances

A chat [started on another instance](/docs/using/conversations/#carry-on-a-chat-on-another-instance) stays out of Needs you on both instances and sends no notifications of its own:

- **Finished.** Reports back to the asking conversation, which enters Needs you only if you are viewing something else.
- **Waiting on you.** Shows on the asking conversation's row naming the remote instance and opens directly to the remote chat. Clears once the next report settles.
- **On its own instance.** Listed in the sidebar badged with its origin conversation; linked instances show it only while running.

### Runs

A [split](/docs/using/orchestration/)'s runs fold under their orchestrator's row behind a count that excludes archived runs. On a computer, the count is one colored dot per run for up to five. Runs auto-expand when one is waiting or open, and follow in start order with status, provider mark, and when linked an instance [badge](/docs/settings/instances/#name-and-switch-instances). Search returns the orchestrator instead of its runs, and bulk selection skips remote runs.

Runs never appear in Needs you or notify on their own. Instead, the orchestrator shows which run is waiting, updates its stage bar, and notifies once per new wait. A proposed split waiting for Start also keeps its conversation in Needs you.

### Pin, remove or snooze

Use a row's right-click menu or a project's menu to pin, remove, or snooze items. Pinned shows the same chats, tickets and projects in Chats and Work, and automatic cleanup skips them. While a pinned row needs you, is working or is snoozed, it shows in that section instead. Pinned projects also come first among Work's projects. You can [drag a row into Pinned](#pinned) too.

**Snooze** hides a chat or ticket for 1 hour, 4 hours, next workday at 9:00 AM skipping weekends, next week on Monday at 9:00 AM, or a custom time. Snoozed items move into a collapsible Snoozed section with **Unsnooze**. Snoozing does not pause agents, change stages, or mark replies read. New blockers or approvals wake snoozed items early. Snoozes belong to the owning instance.

### Rename a chat

Right-click a chat, long-press on phone, or open **More -> Rename**. The command palette, on ⌘P or Space `:`, can do it too. In the web app, run **Rename chat**. In the Mac app, highlight the chat and press ⌘K for its actions, which also include **Pin**, **Snooze** and **Archive**. Names trim to 120 characters and update across the sidebar, search, header, and linked instances without moving the chat in its list. Jira tickets and local tasks keep their source titles. Rename linked chats on their owning instance.

### Archive

Archive conversations from the context menu, **More**, or Space `a` in Vim mode, including bulk selections. Archived items leave all active sections, stop notifying, disappear from linked instances, and move to the collapsible **Archived** section at the bottom, loading 50 per click of **Show more**. Search still finds them. Unarchive via menus, Space `a`, or any new reply, error, approval, or blocker.

To pick several chats, ⌘-click or Shift-click them. In the web app, do it in the sidebar and right-click the selection. In the Mac app, do it on the Chats or Work page, where a bar shows how many are selected and what you can do with them. On the iPhone, tap **Select** in Chats or Work.

Visor auto-archives finished work once per trigger, skipping pinned items, active turns, unread answers, errors, and open decisions:

- Jira-linked conversations whose board-listed ticket reaches Merged, Done, or Stopped, waiting until all board-listed linked tickets reach a terminal status.
- Ticketless chats whose pull request merges on GitHub.
- Clean [cron runs](/docs/using/bot/#schedule-a-cron).

The backend checks Jira tickets and pull requests about once a minute, even when no app is open. It needs the Jira view on for tickets and the GitHub view on for pull requests (see [Settings, Sidebar](/docs/settings/settings/#sidebar)). Chats [in a VM](/docs/using/vms/) aren't checked, so archive those yourself.

Archiving does not delete chats; [chat cleanup](/docs/settings/settings/#chat-cleanup) handles retention normally.

## Arrange the sidebar

Chats and tickets stay where you put them. New activity never reshuffles a list. You can arrange rows inside Pinned, Chats, Unsorted and each project:

- **Drag.** Drop a row on another row in the same section.
- **Keys.** Focus a row and press Alt+Up or Alt+Down. Settings, Keyboard can change them.
- **Menu.** A row's right-click menu has **Move up** and **Move down**.

A row can't move to another section, except into Pinned. Rows in Needs you, Working, Snoozed and Archived, and runs folded under their orchestrator, don't move.

Rows you haven't placed sit at the top of their section, the most recently started first, so a new chat or ticket shows up at the top. Moving a row saves the whole section's order. The order lives on the backend, so the browser, the desktop app and the iPhone all show the same one.

### Pinned

Drag a chat or ticket from any section into Pinned to pin it. Drop it on a pinned row to pin it just above that row, or on the Pinned heading to pin it first. When nothing is pinned yet, a Pinned drop zone appears while you drag.

Pinned chats and tickets move within Pinned with the same drag, keys and menu items, and a pinned project drags within Pinned too. Nothing drags out of Pinned. Use **Unpin** in the row's menu instead.

### Projects

Drag a project's name in Work onto another project to put it in that project's place, or focus the name and press Alt+Up or Alt+Down. The project's menu has **Move up** and **Move down** too.

Pinned projects always come first, so you move a pinned project among the pinned ones and the rest among the rest. A project you add later goes after the ones you moved. Each linked Visor keeps its own projects' order, and directories that aren't projects follow your projects and can't be moved.

### On the iPhone

Touch and hold a row, then drag it within its section or into Pinned, in both the Chats and Work tabs. The row's long-press menu has **Move up** and **Move down**, and VoiceOver offers them as actions. Needs you, Snoozed and Archived rows don't move.

In Work, hold a project's name and drag it onto another project, where it takes that project's place. VoiceOver offers **Move up** and **Move down** as actions on the project's name.

## Search conversations

Click the magnifying glass at the top of the sidebar to filter local tickets and chats by title, key, linked ticket, project name or path, or branch, plus up to 50 matching archived chats. The [command palette](/docs/using/conversations/) matches the same fields. Search does not index message bodies or remote instances.

Chats and Work each keep their own search and filters. Chats searches chats outside any project, and Work searches its projects and Unsorted. Other views that show this bar search everything with Work's filters. The filter button next to it groups its choices:

- In Chats: **Status** (Needs you, Working), **Started by** (You, Crons, Discord, Voice, Heartbeat, Memory reviews, From Visor) and **Linked** (a ticket or pull request).
- In Work: **Project** (every project on the board, plus Unsorted), **Type** (Tickets, Chats) and **Source** (Jira, Local tasks). Also **Stage** (each stage a ticket is in), **Pull request** (has a pull request or linked ticket) and **Status** (Needs you, Working, Done).

Choices under one heading widen the list, and headings narrow each other, so picking Alpha, Unsorted and Working shows the running rows from either place. Each count covers the rows the search leaves, so picking a choice doesn't change the other counts. A choice that matches no rows, or every row, stays hidden unless you picked it, and a heading with nothing left goes away. Projects are the exception: every project on the board stays listed, even one holding every row, and a project with no matching rows shows greyed out unless you already picked it. With fewer than two choices left and none picked, the filter button goes away too. The iPhone tabs use the same menus, with each group under its name. While filters are picked, the filter button fills in; **Clear filters** at the bottom of the menu drops them all.

On Jira, the same search covers your own tickets, and the filter button narrows them by status. Clicking a ticket opens its Jira page, where **Start in Work** in the web app or **Start with Visor** in the Mac app starts work. See [addresses and saved filters](/docs/using/github-and-jira/#addresses-and-saved-filters).

## Adjust layout

Set row density to **Compact** or **Comfortable** in **Settings, Appearance**. Density syncs across linked instances via the leader, where the latest change wins, and so do the sidebar and details widths you drag in the web and Mac apps. Collapsed sections stay per-browser.

Drag dividers to resize navigation and details independently. The web app also has keyboard shortcuts for it in **Settings, Keyboard**. In the Mac app, double-click a divider to reset it. Narrow viewports shrink sidebars temporarily while keeping saved widths. Focus mode hides sidebars until toggled; when headers hide the title, links, or stages in focus mode or on phones, the details panel displays them.

Overflowing conversation toolbar controls move into **More**. Phones use swipe-dismissible bottom sheets for menus and pickers, while desktop uses anchored popovers.
