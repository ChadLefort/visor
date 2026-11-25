---
title: Sidebar and Needs you
description: Home, Needs you, handoffs, pinning, snoozing, archiving, search and layout.
---

## Home

![Home, with the greeting, the Needs you, Today and Todos cards above the composer, and the Needs you list in the sidebar](../../../../assets/screenshots/needs-you.webp)

A new chat outside a project opens on Home. It starts with the greeting, then a line of weather from Home Assistant's first `weather.*` entity, like "62° and partly cloudy". Visor reads the weather at most every ten minutes and hides the line without Home Assistant or a weather entity. A line under it, led by the Needs you shield, says how many things need you and when today's next meeting starts. With nothing to say, either line takes no room.

Cards sit above the composer, each with its icon. Home starts with Needs you, Today and Todos, and you can [customize Home](#customize-home). On a large screen they run up to 1200px wide, wider than the composer. Home lays its cards on 12 columns with 46px rows; each card shows as many whole rows as its box holds. With less than 752px for them, the cards stack in reading order, each as tall as what it shows and no taller than its Medium size. While the day's data loads, the weather and summary lines and the cards show as breathing placeholders, shaped as Home last showed on that device, so nothing moves when the same data arrives. Only a change, like the weather appearing, moves the cards, once. Once loaded, an empty card says so in its middle:

- **Needs you** shows the first five of the sidebar's Needs you rows, marked and colored the same. An approval starts from its row. **All** lists every one. Empty, it says "All clear".
- **Today** shows up to five rows: the rest of today's events, then up to two crons whose chats finished today. **Calendar** opens Calendar. With no events left it says "Free for the rest of today", under any crons that already ran.
- **Todos** shows the first five open todos in Todos' order, with their due day. Check one off, or type in the field and press Enter or its **+** to add one. With no open todos it says "Nothing to do" above the field. **All** opens Todos.
- **Working** shows the chats and tickets running now, here and on linked instances, then the crons that run next with their time. With none it says "Nothing running".
- **Weather** shows the weather now, the next hours or the next days, from Home Assistant's first `weather.*` entity. Without Home Assistant or a weather entity it says "No weather".
- **Clock** shows the time and date.
- **Server** shows one Beszel system.
- **Busiest containers** lists the busiest containers across your servers.

Turning Calendar or Todos off in [Settings, Sidebar](/docs/settings/settings/#sidebar) removes its card.

### Customize Home

The pencil at the top right of Home opens **Customize Home**. There you pick which cards Home shows, where they sit and their size. Each change saves right away, and every device shows it.

- The list of cards to add holds every kind of card. Drag one onto the grid, or press it to put it in the first free spot; a kind can show more than once. A card whose data isn't set up says what it needs instead.
- Customize Home shows Home's grid as Home draws it: drag a card to move it, drag its corner to resize it, or pick it to choose a size. A card moved onto others pushes them down; nothing overlaps. The arrow keys move the picked card, Shift and an arrow key resize it, and Delete removes it.
- The picked card's panel sets its size, and **Remove from Home** takes it off.
- **Reset** goes back to Needs you, Today and Todos. Removing, reordering and Reset offer **Undo**. **Done** returns to Home.

On a phone, Customize Home lists the cards in the order a phone shows them; reordering there rearranges the wide layout to match.

On a phone the cards stack and scroll above the composer. The composer is always one row: +, the field, the mic and Send. Chips above it show the model, its effort and two rings: how full the chat's context is, and your account's fullest usage window, like the week. Tap a ring for its details. On the home page the chips always show. In a chat they show while you type, and go when you tap elsewhere on the page with nothing typed. They show by themselves when the model can't run or the model list fails to load. + attaches files, links a todo, event, ticket or pull request, picks a new chat's folder and turns on shell mode. While you type in a card's field, like a new todo, the composer steps aside so the field shows above the keyboard.

## Organize the sidebar

The desktop sidebar has an icon rail beside a collapsible work list. Code keeps the rail and hides the conversation list. Expanded diffs, PR files and checks, terminals and artifacts keep the rail too. Only a full-screen conversation hides it.

File navigation uses the saved sidebar width, excluding the rail's 60 pixels. The native Mac app reserves room beside the rail for window buttons. On phones, the sidebar scrolls as one drawer.

Needs you stays above route-specific content, including Jira, and remembers whether it is collapsed. It mixes tickets and chats, labels linked work with its device and ignores the route's search and filters. Events about to start and due todos come first, as [reminders](/docs/using/planning/#reminders-in-needs-you). After the agents' rows come [Jira handoffs, your PRs and review requests](#handoffs-prs-and-reviews), then, with [Beszel](/docs/connect/beszel/) connected, a row for a server that's down or a disk past 90% full. It opens the server's page. It shows seven rows, and Show more lists the rest. You can [dismiss](#dismiss-a-row) any row that isn't an agent's.

The other lists include Working, Pinned, the view's Recent chats, Projects or Tickets and Assigned, then Snoozed. Needs you and Working show the same rows in every view. Under Projects, a chat in Needs you or Working also stays under its project, marked with its status. Apart from that, no conversation shows in two lists. A folded project counts its running chats beside its name. Rows show the conversation model's provider mark.

Below Needs you, Jira's My tickets lists your other active board tickets and says what each waits on, such as review or QA. Searching or choosing statuses also finds tickets that are in Needs you, and completed ones. GitHub groups PRs and review requests by repository, with its own search and filters. Like My tickets, it leaves out PRs that a Needs you row covers until you search or choose a filter. It always keeps the PR you have open.

### Handoffs, PRs and reviews

Needs you reads the same GitHub and Jira data as those views, and only when they're available. Each row says what to do and why. It opens the Jira issue, with its PRs and status menu, or the PR. Those pages read fresh data, so check there before acting. Visor never moves a ticket or merges a PR for you.

| Row                             | When                                                                                                                                               |
| ------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------- |
| Merge PR                        | The ticket passed QA, is assigned to you, and every linked PR is approved, passing checks and mergeable                                            |
| Unblock merge                   | The ticket passed QA and is assigned to you, but a linked PR is a draft, failing checks, conflicting or not approved. The row says which           |
| Fix checks or Resolve conflicts | One of your PRs has failing checks or conflicts. The row says which                                                                                |
| Check PRs                       | The ticket passed QA and is assigned to you, but GitHub hasn't settled checks or conflicts, or no open PR of yours names it                        |
| Address review feedback         | One of your PRs has changes requested                                                                                                              |
| Move to QA                      | The ticket is in a Review status and every linked PR is approved, with no drafts, failing checks or conflicts. It names the board's Testing status |
| Review PR                       | Someone asked for your review on an open, ready PR that isn't approved yet                                                                         |

Only your active tickets get handoffs. Being assigned, or being in another status, adds nothing on its own. A ticket's linked PRs are your open PRs whose branch or title names it, plus the rest of their stacks unless a part names another ticket.

Your other PRs ask to be merged once they're approved, passing checks and mergeable. A ticket on the board decides when its PRs merge. A PR for a ticket still in QA doesn't ask, and none asks before Visor has read Jira. Drafts and PRs waiting on checks or reviews add nothing.

Each ticket has one row. A ticket an agent row already shows keeps that row. Your PRs and review requests for a ticket join its handoff row, which also says what's failing if it didn't already. A PR that names no ticket has its own row. Ready to merge comes first, then what's blocked or failing, then feedback, then reviews. Within each group, the longest waiting comes first. Rows leave when GitHub or Jira no longer shows the need.

### Rows from linked instances

Each [linked instance](/docs/settings/instances/) shares its own reminders, handoffs, PRs, reviews, model fallbacks and server rows, and Needs you lists them among yours by the same rules. Each ends with the badge of the instance it came from, in the iPhone app too, and selecting it opens it there. A Jira issue or PR that two instances both list shows once, as this instance lists it. A ticket an agent row already shows, here or on a linked instance, keeps that row. An instance never passes on rows it got from another one.

Linked instances share dismissals. Dismiss a row, or choose **Undo** or **Restore**, and the others change straight away. One that was asleep or off the network catches up the next time either of them reads Needs you from the other. A PR or Jira issue that two instances both list hides on both when they use the same default Jira board, because each groups PRs under tickets by that board. A todo from another instance has no **Done** here, so check it off there. When an instance stops answering, its rows go until it's back, as its chats do.

### Dismiss a row

Right-click a reminder, handoff, PR or review row in the sidebar or on Home, long-press it on a phone, or focus it and press Shift+F10 or the menu key, including after `j` and `k` in Vim mode. The menu has two choices:

| Choice                 | Hides                                                                   | Comes back                                                                                                                                           |
| ---------------------- | ----------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Dismiss**            | An event's occurrence on its day                                        | The next occurrence, like next week's Garbage Day                                                                                                    |
|                        | A due todo                                                              | Tomorrow, if it's still due, or sooner if you move its due time                                                                                      |
|                        | A ticket, PR or review row, and any other kind                          | When the row changes: its action, its PRs or what's wrong with them, like checks failing again after a push. PRs listed in another order don't count |
|                        | A server down or a full disk                                            | When it clears and happens again, or Visor restarts                                                                                                  |
| **Don't suggest this** | A ticket's or PR's action, like PROJ-123's Move to QA, whatever the why | When the item needs a different action. Its other actions always show                                                                                |
|                        | A whole event series, or a todo                                         | Never, until you restore it                                                                                                                          |

A toast says Dismissed or Not suggesting, with **Undo**. **Show dismissed** at the bottom of Needs you lists everything hidden and for how long, each with **Restore**. Hidden rows drop out of the Needs you counts in the sidebar, on Home and in the top bar. A PR you hide shows in the GitHub list again.

The backend keeps dismissals, so they apply on every device. Expired ones clear on their own. A dismissed row that has left loses its dismissal, so the same failure on another day shows again. Only the instance the row came from decides that, once it has read GitHub and Jira, and only while every linked instance answers and none of them still lists the row. A row that an agent's row covers for now hasn't left. A Don't suggest this clears once what it hid is gone, like a closed PR, a done ticket or a deleted todo, and the same instance decides. Neither clears in its first hour, in case another device has read more. A few days of calendar can't show that an event series has ended, so its Don't suggest this stays until you restore it. Visor remembers a restore for 90 days, so an instance that comes back after longer can bring the dismissal back. The `visor` Home view reads GitHub and Jira itself and doesn't apply dismissals.

### Read finished answers

Finished conversations stay in Needs you, marked finished, until the answer appears in the focused, visible conversation pane. Prefetching, background tabs and hidden conversations do not count.

Each later finished answer needs another view. Opening an old answer can't clear a newer one, and answers from before tracking started don't flood Needs you. Viewing an approval or blocker never dismisses it.

A reply to something you said to [Home Assistant](/docs/using/voice/#home-assistant-voice) or wrote to the [Discord](/docs/connect/discord/) bot reaches you there. It doesn't show in Needs you, on this instance or a linked one, whether it finished or asks something, and it sends no notification. The chat stays in the chat list, marked as usual. A reply that couldn't reach you there shows in Needs you and notifies, and the chat keeps showing until you open it. That happens when Discord can't post it, Home Assistant stops waiting or Visor restarts mid-request. Anything Visor adds to the chat on its own shows and notifies the same way. The exception is a chat that a Discord DM or thread talks to: while Discord is connected, it sends no notification for those, as before. Crons and the heartbeat still show in Needs you even when they also post to Discord.

### Answer what Visor asked

A conversation whose turn ended with a question or suggested replies is waiting on you. It stays in Needs you, marked **Asked you** with a question icon instead of finished, until you answer. Viewing it doesn't clear it, but any message you send does. Suggested replies also go with any later message, like a subagent's report. Its notification shows the question, or lists the suggested replies when Visor didn't write one. Linked instances show the same mark.

Linked rows show the same state, but only opening the conversation on the instance that owns it marks it viewed.

### Chats on other instances

Work handed to another instance stays quiet. The conversation that asked for it is the one that shows. A chat one conversation [started on another instance](/docs/using/conversations/#carry-on-a-chat-on-another-instance) never has a row of its own in Needs you, on either instance:

- **Finished:** it's never marked finished. Its answer comes back to the conversation that asked as a report, and that conversation is marked finished only if you've moved away from it, as with any reply.
- **Waiting on you:** when it asks a question, needs an approval, is blocked or fails, the conversation that asked gets one row, marked with who's waiting, like "GLaDOS asks a question". Opening it goes to the chat on that instance, where the question is. The row goes once the chat's next report says it isn't waiting.
- **On its own instance,** it stays in the sidebar marked with where it came from: "from", MacBook's badge, then the title of the chat that asked. It sends no notifications. Linked instances see it only while it's working.

### Runs

A [split](/docs/using/orchestration/)'s runs fold under the orchestrator's row wherever that row shows, and have no rows of their own there. A pill at the end of the orchestrator's row counts its runs, here and on other instances, leaving out archived ones. Select it to fold or unfold them. Until you do, the runs unfold while one waits on you or is the conversation you have open.

Runs here follow the orchestrator's row in the order they started, each with its status and then its model provider's mark. The arrow keys and Vim's `j` and `k` move through them like any row. Runs on other instances come last, and opening one opens it on that instance. Selecting several rows leaves those out. Once this instance is linked to another, every run ends with the [badge](/docs/settings/instances/#name-and-switch-instances) of the instance it runs on, this one included. A single instance shows none. An instance on an older version doesn't say which provider its runs use, so they show no provider mark. An orchestrator's row from another linked instance has the same pill and runs, each with its instance's badge: a run on this instance opens here, and the rest open on theirs. An instance on an older version sends no runs, so its row has no pill. A run keeps its own row in a list where its orchestrator has none, or when the orchestrator is archived. Search shows the orchestrator in place of a run.

Needs you never shows a run, on any instance, and a run sends no notifications. The orchestrator shows for it. While a run waits, the orchestrator's row names it, like "Update the loader tests asks a question and 1 more", with the instance for a run elsewhere, like "API part on Studio asks a question". Its stage bar says "1 run needs you". Each new wait notifies once. A split waiting for Start, a chat's runs included, keeps its conversation in Needs you. Its row shows the agent's question when it asked one, and otherwise "Proposed a split into 3 parts, waiting for you to start it."

### Pin, remove or snooze

Right-click a chat or ticket, or use a project's menu, to pin it. Pins appear above the view's own list. Conversations that need you, are running or are snoozed stay in those sections and keep their pins. Pinned projects come first under Projects, and cleanup never removes pinned chats.

The same menu removes a chat, ticket or local task after you confirm.

A chat or ticket's **Snooze** menu offers one hour, four hours, next workday, next week or a chosen date and time. Next workday skips weekends. Next week is the following Monday. Both return at 9:00 AM local time, and the picker shows every return time.

Snoozed items move out of Needs you and Working into a collapsible Snoozed section with an Unsnooze button. Snoozing does not pause the agent, change workflow status or mark an answer viewed.

When the snooze runs out, the item goes back to its usual place. A new blocker or approval brings it back early, but you can still snooze something that already needs you. Search still finds it. Snoozes live on the instance that owns the conversation. To unsnooze a linked row, open it there.

### Rename a chat

Right-click a chat, or long-press it on a phone, and choose **Rename**. In an open chat, **More → Rename** and the palette's **Rename chat**, from ⌘P or Vim's Space `:`, do the same. A box opens just above the title being renamed, like the editor's rename box, with the whole name selected. Enter saves. Escape or clicking away keeps the old name, and so does an unchanged or blank name. Visor trims names, which can be up to 120 characters.

The new name shows everywhere the chat's title does: the sidebar, Needs you, Recent, Projects, search, the conversation header and linked instances. Renaming doesn't move the chat up its list. Jira tickets and local tasks aren't renamed here, since Jira and the task own their titles. Rename a linked row on its owning instance.

### Archive

Archive a chat or ticket from its right-click menu, the conversation toolbar's More menu, or Space `a` in Vim mode. Selected rows archive together. Archived conversations leave Needs you, Working, Pinned, Recent, Projects and Tickets, send no notifications and don't show on linked instances. They live in the Archived section at the bottom of the sidebar, folded away until you open it. Its heading shows how many there are. Open it to list the 50 most recently archived, and **Show more** after the last row lists 50 more until none are left. Search still finds them. To bring one back, use its Unarchive button, the same menus or Space `a`. An archived conversation you open by its address still shows Unarchive in More, and you can rename, pin and remove it like any other.

A new answer, an error, an approval or a blocker brings an archived conversation back on its own. Sending a message to it brings it back once Visor answers.

Visor also archives work that's done, using the Jira and GitHub reads Needs you already makes:

- A conversation linked to a Jira ticket, when the ticket reaches a status the board maps as Merged, Done or Stopped. A chat linked to several tickets waits until each one the board lists has got there. A ticket the board doesn't list, like a sub-task, doesn't hold it back.
- A chat with no ticket, when its pull request merges. Once a chat's PR leaves your open list, Visor reads GitHub's merged list to tell a merge from a close.
- A [cron run](/docs/using/bot/#schedule-a-cron) that finishes cleanly.

It leaves pinned conversations alone and waits while one is working, has an unread answer, an error or a decision for you. Each reason archives a conversation once, so one you bring back stays until something new, like a later status, happens. Archived conversations stay until you remove them. Archiving adds no cleanup of its own, and [chat cleanup](/docs/settings/settings/#chat-cleanup) treats them like any other chat.

## Search conversations

The Search conversations icon below Needs you opens and focuses a field. It stays open while there's a query, and its animation follows your reduced-motion setting.

Outside Jira and GitHub, it searches this instance's tickets and chats across sidebar views. It matches titles, keys, linked-ticket details, project names and paths, and branches. Up to 50 matching archived conversations show below the others under **Archived**. The [command palette](/docs/using/conversations/) finds them the same way once you type. It doesn't search message bodies or conversations on other instances.

On Jira, these controls search and filter board tickets without a second search field or status chips. Opening an assigned ticket's key or title shows its Jira page. Only the separate play button starts work.

The filter button highlights while active and shows how many choices are on. Its menu shows counts and checks and stays open while you pick several. The X beside the button clears them all. Choices include Chats, Tickets, Needs you, Working, Done, Jira, Local and origins such as Yours, Crons and Linked. Statuses, sources and Linked sit in separate sections. Several choices in one section show anything that matches any of them, and each section narrows the others. Visor hides an unselected filter that would show nothing or everything. Board keeps its own Jira, local-task and chat filters.

See [addresses and saved filters](/docs/using/github-and-jira/#addresses-and-saved-filters) for URL and reload behavior.

## Adjust layout

Settings, Appearance chooses Compact (the default) or Comfortable rows for every sidebar section. Density and the navigation and details widths you drag follow linked instances through the leader, and the newest change wins. Folding stays local to each browser.

Navigation and details have independent widths. Desktop drawers use the same saved widths as their sidebars. Visor adopts old browser-local widths only if the instance has no saved widths.

Drag a divider, or focus it and use the resize keys in Settings, Keyboard. When the viewport shrinks, the sidebars narrow to leave room for the conversation and keep their saved sizes for later. Stage progress and toolbar actions fit the width the conversation has, including when a sidebar widens.

Focus mode starts with no sidebars. On desktop, the details icon docks the panel and the menu icon slides navigation in. When the header leaves out the title, links and stages, the details panel shows them. That includes focus mode and phones. On narrow screens, details use a sheet.

Subtle dividers split the conversation controls into workflow, workspace tools and layout actions. More holds extra actions, not copies of buttons you can already see. When controls stop fitting, their actions move into More.

On phones, action menus, filters and larger choice lists use scrollable bottom sheets with a close button and swipe dismissal. Text-only choices line up with the heading. Counts and selection marks sit on the right. Meaningful icons and avatars keep their spacing. Desktop uses anchored popovers. Inline autocomplete, color pickers and shortcut capture keep their own controls.
