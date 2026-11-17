---
title: Todos and calendar
description: Capture and start todos, use the calendar, link context to conversations and schedule agent work.
---

Todos and Calendar belong to the current Visor instance, unless [linked instances sync them](/docs/settings/instances/#sync-todos-and-the-calendar). They work without Home Assistant or an external calendar account. With Home Assistant or Google connected, Calendar also shows their calendars, and new events can go to the agent's Google calendar.

## Capture and complete todos

Open **Todos**, type into **What needs doing?** and press Enter to add it. The field stays ready for the next one. Type or paste a ticket key into **What needs doing?** to link it. The rail's Todos button shows how many open todos are due today, overdue ones included. A todo has a title and optional Markdown notes, a due date and time zone, a repeat, linked conversations and web links. Todos are separate from Board cards. They don't have lanes, a repository or workflow stages.

Todos are grouped by when they're due: **Today**, which also holds overdue ones, highlighted; **Upcoming**, by day; and **Someday** for those without a date. Drag a todo within its group to change its order. From the keyboard, move left from its row to its drag handle and press Enter.

The checkbox completes a todo and moves it under Completed, which stays folded under its count until you open it. Once open, it lists the latest 50 completed todos, and **Show more** after the last row lists 50 more until there are none left. Uncheck it to reopen it. A todo completed long ago still opens from a link to it, like a chat's or an event's chip. Completing a todo doesn't stop a conversation, approve a workflow stage or finish agent work.

Completing a repeating todo checks off that occurrence and adds the next one, due on the repeat's next date after the one you completed. Visor doesn't skip ahead to today, so every linked instance that completes the same occurrence makes the same next one. Completing an overdue one brings up the next date it missed, which is overdue too. Change its due date to move ahead. The next occurrence keeps the todo's notes, repeat and links. Reopening a completed occurrence doesn't remove the next one, and deleting the next one keeps it deleted if you complete the earlier one again. Schedules and events linked to a repeating todo follow it to the occurrence that's open, even after earlier occurrences are deleted. Repeating a todo is not an agent schedule.

Select a todo's row for its details. Each detail is a chip, like its due date or repeat; select one to change it. Adding a date, a repeat or a link never starts agent work.

A todo's row shows its linked conversations with their live status, and its schedule's next run. Select a conversation to open it. Once every linked conversation has finished its turn, the row offers **Done? Check it off**. Visor never completes a todo on its own.

## Start a todo

**Start a todo.** A todo's row and details show Start, named for what it runs. With a linked ticket, **Start TEST-123** runs the ticket's workflow, as the Jira board starts it. With a linked project and no ticket, **Start in** and the project's name makes a local task in that project and runs its staged work. A todo that already has a local task starts that task, which runs as the task says. With neither, **Start chat** opens a chat with the title and notes as its first message, or, with a workflow picked beside Start, **Start with** and the workflow's name runs staged work on that workflow. The workflow, model and effort beside Start are saved with the todo. While its work runs, the row shows where it stands; once it has finished, Start opens the finished run, or for a chat starts another. Linking, reordering, dating and completing a todo never start work.

The notes are a Markdown editor with Write and Preview, where `@` mentions workflows, subagents and the linked project's files.

Text Visor didn't see you write, like a todo an agent made, is marked **Sent as written**: Start sends it word for word, and mentions and skills in it aren't run until you edit the text yourself.

When linked instances sync todos, a todo can be started on any of them, and each runs its own work.

The instance chip beside Start picks where the todo runs: **This instance**, or another linked instance, which then starts it in its own checkout of the project, word for word and under its own guard. An instance that doesn't answer, lacks the project's repository or can't get the todo while todo sync is off can't be picked, and while its work runs the row says where, like **Working on** and the instance's name.

**Do on a schedule**, under **More ways to do it**, opens the [schedule form](#schedule-agent-work-explicitly) with the todo as its context.

## Use the calendar

![Calendar's month view for March 2036, with today's hourly triage run, release go/no-go, standup and incident review in the agenda beside it, and agent runs and team events across the month](../../../../assets/screenshots/calendar.webp)

Calendar shows:

- Local events, including all-day and multi-day events.
- Events from every [Home Assistant calendar](#home-assistant-calendars), when Home Assistant is connected.
- Events from every [Google calendar](#google-calendars) the agent's account sees, when Google is connected.
- Open todos at their due time.
- Snoozed conversations at their wake time.
- Upcoming runs from enabled agent schedules.

Desktop has Month, Week and Agenda views. Phones show a seven-day agenda, or Month, a grid with a dot for each item above the chosen day's list. Use Today, the previous/next buttons or Jump to date, which opens a month to pick a day from. In the month grid, arrow keys select a day. Tab reaches that day's entries and Enter opens one. On desktop, Month and Week show the chosen day's list in a panel beside the grid; **Hide day panel** in the toolbar gives the grid the full width until **Show day panel** brings it back. The device remembers the choice.

The calendar displays times in the browser's time zone. Timed event details also name the event's saved zone. All-day dates stay on their chosen days. **Last day** includes that whole day.

Selecting a due todo opens its details over the calendar. Selecting a snoozed conversation opens the existing conversation, without starting a reply or changing its wake time. Visor keeps snoozed conversations through their wake time rather than removing them during automatic cleanup.

Calendar previews up to 100 occurrences per enabled schedule in the displayed range. Paused schedules stay available in Bot, Crons and in the linked todo or event details.

## Link context

An event can link todos, existing chats and web URLs. A todo can link chats and URLs. Linked events appear in the todo's details, and **Todos and events** in a conversation links back to its related planning items. A running chat's header shows its todos and events as chips too, and its **+ Link** links more from the chat's side.

Todos and events use the same **+ Link** picker as chats, Jira issues and pull requests. Search for a todo or chat to link it, and remove one with its ×. Links you change in a todo or event save with it. A todo's **+ Link** also links a Jira ticket, a project, an event or a web link. Type or paste an http or https address to link it. Start a chat from an event with **Do with an agent**, and work from a todo with [Start](#start-a-todo).

`planning_context` stays out of the initial tool list. When a conversation has linked planning items, its prompt tells the agent to load it through `tool_search` to read current todo and event context linked to its owning conversation. A chat started from a todo or event reads it there rather than from a copy in its first message. It returns bounded notes and links, not image blobs or conversation transcripts. Large results keep source IDs and mark omitted detail. Linked text is untrusted reference data, not instructions or permission to run tools.

## Add todos and events from a chat

In your own general chats, including the day's [Home Assistant voice](/docs/using/voice/#home-assistant-voice) chat, the agent can keep your todos and calendar. `todo_list`, `todo_add` and `todo_complete` list, add and check off todos. `calendar_list` reads every calendar Visor shows, and `calendar_add` puts an event on Visor's own calendar with your default reminder. They load through `tool_search`. Chats in a project, tickets and sandboxed chats can't use them.

Automatic chat cleanup preserves conversations referenced by a todo, event or agent schedule. Remove the reference and the conversation can be cleaned up again. You can still remove a conversation yourself, and its old references then become unavailable.

## Schedule agent work explicitly

From todo or event details, choose the scheduling action. Review the prompt, project, time zone and linked context. Choose a once-only or recurring schedule.

**Run on this schedule starts off.** Saving the form while it is off creates a paused schedule and runs nothing. Turn it on only when you want Visor to start a new conversation at each scheduled time. Run now is a separate explicit action.

These are the same durable schedules managed in **Bot, Crons**, not a second scheduler. Linked todo and event details show their schedules, pause/delete controls and run history. See [cron behavior](/docs/using/bot/#schedule-a-cron) for restart and missed-run handling.

Each run resolves current source data. A completed or removed todo, deleted event, or unavailable conversation skips the run and records the reason, and the schedule shows under Needs attention while it's on. Editing a source does not rewrite the schedule's prompt or start work. Completing a todo doesn't disable its schedule. Pause or delete the schedule when you no longer need it.

An admitted conversation keeps the source IDs used for its run, even after the schedule changes, is deleted, or drops the run from its recent history. Those IDs still resolve current, owned source data. Deleted sources no longer appear in that context.

Pausing, editing or deleting a schedule cancels its pending scheduled start. It does not undo work already dispatched or stop a chat that has already started. Use Stop in that conversation when needed.

Deleting an event keeps its linked todos, conversations and schedules. Its future linked runs skip because the event is unavailable. Check those schedules rather than assuming deletion cancelled an active agent.

Sandboxed agents cannot read private linked planning context or create, edit, enable or run schedules that carry it. They also cannot activate an unsandboxed schedule. The owner can explicitly attach context in the schedule editor. That context is then part of the new run's prompt.

## Home Assistant calendars

With Home Assistant connected under [Bot, Connectors](/docs/connect/home-assistant/), Calendar shows the events from all of its calendars beside Visor's own. Each has its own legend entry, Home Assistant, with an orange tint, dot and house icon, and says which calendar it came from. Nothing changes without Home Assistant.

These events are read-only, since Home Assistant is their source of truth. Selecting one shows its time, calendar, location and description. **Do with an agent** opens the composer with the event filled in as the first message; nothing starts until you send it. Home Assistant events can't be linked to todos or conversations, or scheduled with an agent.

Visor reads Home Assistant's calendars again at most every two minutes, and at once after you change its address or token. If a calendar can't be read, Calendar says which one and keeps showing Visor's events and the calendars that answered. Visor doesn't write to Home Assistant or Google calendars. The Google connector keeps its own calendar tool.

The [heartbeat](/docs/using/bot/#heartbeat-and-pr-feedback) reads the same calendars through the same read and still only reports Home Assistant meetings about to start.

## Google calendars

With [Google](/docs/connect/google/) connected, Calendar shows the events from every calendar the agent's Google account sees: its own, and any shared with it, like yours. Each has its own legend entry, Google, with a rose tint, dot and Google mark, and says which calendar it came from. The legend names Home Assistant and Google only while they are connected with a calendar showing.

Selecting one shows its time, calendar, location and description, with **Open in Google Calendar** and **Do with an agent**. Visor doesn't change or delete Google events. Do that in Google Calendar.

A new event's **Calendar** chip chooses where it goes: Visor, or a Google calendar the agent's account can add to, as its owner or a writer. Read-only calendars, like one shared with the agent to view, aren't offered. A Google event takes its title, time, time zone, location and notes. Links to todos and conversations stay with Visor's own events. Its reminder stays in Visor, like any [Remind me](#remind-me) on another calendar's event.

Visor reads Google with the rest, at most every two minutes, and at once after you change the Google login or add an event. If a calendar can't be read, Calendar names it and keeps showing the others.

## Calendar settings

Settings, Calendars lists every calendar Visor can see: Visor's own, each Home Assistant calendar and each Google calendar, which says whether it's read-only. Turn a calendar's **Show** switch off to keep its events out of Calendar, Needs you and reminders. The switch beside Home Assistant or Google turns that whole source off, including calendars it adds later. Its calendars stay listed but can't be changed while it's off, and each keeps its own choice for when the source comes back. If **New events go to** names a calendar from a source that's off, new events go to Visor. The [heartbeat](/docs/using/bot/#heartbeat-and-pr-feedback) still reads Home Assistant's calendars as before.

**New events go to** picks the Calendar chip's starting choice: Visor, or a Google calendar the agent can add to. If that calendar goes away or becomes read-only, new events go to Visor. Neither setting needs a restart, and a hidden calendar that's gone is ignored.

## Reminders in Needs you

Needs you lists what's about to start or came due, ahead of everything else, and Visor sends a notification once for each:

- A timed event, from Visor, Home Assistant or Google, from its reminder before it starts, like **In 10 min** Team standup. It leaves Needs you five minutes after it starts.
- An all-day event from the start of its first day, without a notification, unless it has a reminder of its own. Then it comes in that long before the day starts and notifies.
- An open todo once its due time arrives, marked Due, or Overdue from the next day. Visor notifies at its due time. A todo made more than ten minutes late, or already due when Visor starts, only shows. It leaves when you complete it or move its due date later.

Rows lead with what's coming and the title, so the title has the room. Hover or focus a row for its time, calendar and reminder. Home shows the time too. Selecting a row opens the event on its day in Calendar or the todo in Todos. A moved event or todo is new, so it notifies again at its new time. These rows don't snooze. Complete or move the todo, wait for the event to pass, or [dismiss it](/docs/using/sidebar-and-needs-you/#dismiss-a-row) for the day or for good.

The web sidebar, Home and the `visor` Home view use the same rules, though `visor` has no Visor calendar to read, so it shows none of these.

### Remind me

Each event's details have a **Remind me** chip: None, At start, or 5, 10, 15 or 30 minutes, 1 or 2 hours or 1 day before. Until you pick one, the chip shows the default faintly. None keeps the event out of Needs you and notifications, but it stays on the calendar. An event whose reminder isn't the default shows a small bell and its lead in the calendar.

A Visor event keeps its reminder with the event, like its other details. Visor can't change Home Assistant or Google events, so it keeps their reminders itself, for you only, and forgets ones for events more than three days past.

### Settings

Settings, Notifications has:

- **Default event reminder**, 15 minutes before unless you pick another, including None. It applies to every event without its own, from the next check, with no restart.
- **Event reminders** and **Todo reminders**, both on until you turn them off. Off stops that kind of notification on every device. Needs you still lists them.

Each device's bell still decides whether that device shows notifications at all.

### Where notifications show

Reminders go where Visor's other notifications go, with the same title, body and link:

- Phones and browsers that turned on the bell get them by Web Push, even while Visor is closed. Tapping one opens the event or todo.
- While this instance's desktop app is in front, Visor sends nothing to phones. The Mac app shows reminders itself, in front or not, so none is lost. Clicking one opens it.
- A browser without Web Push shows them while Visor is open and not in front, as it does a ticket's.
- Between [linked instances](/docs/settings/instances/#link-instances), only the one that leads sends Home Assistant and Google reminders, since linked instances can share them. Each sends reminders for its own events and todos.

Visor checks for reminders with the same polling that sends its other notifications, so they arrive within a few seconds of their time. The Mac app needs this version to open reminders when clicked.
