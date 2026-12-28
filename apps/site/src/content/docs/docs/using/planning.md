---
title: Todos and calendar
description: Capture and start todos, use the calendar, link context to conversations and schedule agent work.
---

Todos and Calendar are local to each Visor instance unless [linked instances sync them](/docs/settings/instances/#sync-todos-and-the-calendar). They require no external accounts, and optionally show Home Assistant and Google calendars when connected.

## Capture and complete todos

Open **Todos**, type into **What needs doing?**, and press Enter. On the iPhone, tap **+** and type into **Add a todo**. In the web app, typing or pasting a Jira ticket key links it automatically. In the Mac app, pick the ticket with **+ Link** beside the field, and on the iPhone with the **+** in the field. The rail badge counts open todos due today, including overdue ones. Each todo supports Markdown notes, due date and time zone, repeat schedule, linked conversations, and web URLs. Todos are separate from the tickets and local tasks in Work and have no lanes, repository, or workflow stages.

Todos group into **Today** including overdue items, **Upcoming** by day, and **Someday** for undated items. Reorder within a group by dragging, or in the web app by pressing Enter on the row's drag handle. In the web and Mac apps, switch **When** to **Project** at the top of the page to group them by project. The search and filter are there too.

Checking a todo moves it under **Completed**, and unchecking reopens it. The web app loads 50 per click of **Show more**. The Mac and iPhone apps show only todos completed in the last 7 days. Completing a todo never stops active conversations or approves stages, and Visor never auto-completes todos. Once linked chats finish, the row offers **Done? Check it off**.

Completing a repeating todo generates the next occurrence from the completed occurrence's due date rather than today, keeping synced instances consistent, while preserving notes, repeat rules, and links. Linked schedules and events automatically follow the open occurrence. Reopening a completed occurrence does not delete the generated next occurrence. Repeating todos do not schedule agent runs.

Select a todo to edit its detail chips, such as due date, repeat, and links, and inspect live status for linked conversations and schedules.

## Start a todo

In the web app, a todo's **Start** button adapts to its links:

- **Linked ticket.** **Start TEST-123** runs the ticket's workflow.
- **Linked project without ticket.** **Start in `<project>`** creates and runs a local task. **Start task** runs a local task that's already linked.
- **Neither.** **Start chat** starts a chat with the title and notes, or **Start with `<workflow>`** runs staged work on a chosen workflow.

Once that work has finished, the button reads **Open the finished run** or **Start another chat**. In the Mac and iPhone apps the button always reads **Start** in the open todo and **Start chat** on its row, and starts the same work.

Workflow, model, and effort choices beside Start save with the todo. In the Mac and iPhone apps they're **Runs as** and **Model** in the todo, without effort. Todo notes support Markdown plus `@` mentions for workflows, subagents, and linked project files, which the web app offers as you type. Todos you did not write, such as agent-created todos, disable mentions and skills until you edit them. The web app marks them **Sent as written**.

With synced todos, any linked instance can start a todo independently. Use the instance chip beside Start, or **Runs on** in the Mac and iPhone apps, to target another linked instance that has the repository and todo access. Choose **Do on a schedule**, under **More ways to do it** in the web app, to open the [schedule form](#schedule-agent-work-explicitly).

## Use the calendar

![Calendar's month view for March 2036, with today's hourly triage run, go/no-go, standup and incident review in the agenda beside it, and agent runs and team events across the month](../../../../assets/screenshots/calendar.webp)

Calendar combines:

- Local events, including all-day and multi-day events with **Last day** inclusive.
- Connected [Home Assistant calendar](#home-assistant-calendars) and [Google calendar](#google-calendars) events.
- Open todos at their due time.
- Snoozed conversations at their wake time, protected from automatic cleanup until wake time.
- Upcoming runs from enabled agent schedules, previewing up to 289 runs per day per schedule and collapsing days with more than 4 runs into a summary row. Paused schedules stay in Bot, Crons and linked details.

Desktop offers Month, Week, and Agenda views with a toggleable day panel on Month and Week; phones offer a 7-day agenda and Month grid. Times display in your browser's time zone, while timed event details also note the saved zone. Use arrow keys and Tab or Enter to navigate days and entries. In the Mac app, ⌘← and ⌘→ go to the previous and next period, **Go to a date** jumps to a day, and the filter button hides kinds, calendars or schedules on that Mac.

The Visor iPhone app shows a Day, Week, Month or Year calendar and remembers your choice. Pinch to zoom between them, or tap a month in the year, a selected day in the month or a day in the week to open it. Swipe sideways to move a period at a time and use **Today** to come back. Tap a day in the month to see its events below. Due todos, snoozed chats and upcoming cron runs show there too: tap one to edit the todo, open the chat or open the cron. Use the filter button to hide kinds, calendars or crons on the phone. To hide a calendar on every device, or to pick where new events go, use [Settings, Calendars](#calendar-settings) on the iPhone, which has the same **Show** switches and **New events go to** as the web.

## Link context

Events link todos, chats, and web URLs; todos also link Jira tickets, projects, and events. All linking uses the shared **+ Link** picker, called **Add link** in the Mac app's open todos and events and also shown in a running chat's header and **Todos and events** panel. Start work from an event with **Do with an agent**, or from a todo with [Start](#start-a-todo).

Conversations with linked planning items load `planning_context` on demand via `tool_search`, with subagents inheriting their parent's links, to fetch bounded notes, URLs, and source IDs without image blobs or transcripts. Linked text is untrusted data, not instructions.

## Add todos and events from a chat

General chats, including [Home Assistant voice](/docs/using/voice/#home-assistant-voice), can load the `todos` and `calendar` tools via `tool_search`. You can ask one for a reminder in 20 minutes, to find an event by its name up to a year ahead, to reopen a todo it checked off by mistake, or to delete the finished ones. Project chats, tickets, and sandboxed chats cannot use them.

Automatic chat cleanup skips conversations referenced by any todo, event, or schedule until you remove the reference, though you can still delete them manually.

## Schedule agent work explicitly

Schedule a once-only or recurring run from a todo or event's details. **Run on this schedule** starts off, so saving creates a paused schedule until you explicitly enable it or click **Run now**.

These use the same durable scheduler as **Bot, Crons**. See [cron behavior](/docs/using/bot/#schedule-a-cron):

- Each run resolves current linked data. Completed or deleted todos, deleted events, or unavailable chats skip the run, record the reason, and flag the schedule under **Needs attention**.
- Editing a source never rewrites the prompt or triggers a run; completing a todo or deleting an event does not disable its schedule or stop active chats.
- Admitted conversations retain their source IDs even if the schedule is later edited or deleted.
- Pausing, editing, or deleting a schedule cancels future ticks without stopping already-running chats.
- Sandboxed agents cannot access private linked context, and can only list schedules and turn them off.

## Home Assistant calendars

When [Bot, Connectors](/docs/connect/home-assistant/) connects Home Assistant, Calendar shows all its calendars. Each has the swatch chosen in Settings, Calendars, or else the calendar's own color, or else one Visor picks and keeps for it. Visor polls them at most every two minutes, and immediately when the config changes. Failed calendars show a warning without hiding others.

Home Assistant events are read-only and cannot link to todos, chats, or schedules. **Do with an agent** prefills a composer message without auto-sending. The [heartbeat](/docs/using/bot/#heartbeat-and-pr-feedback) reads the same cached calendars for upcoming meetings.

## Google calendars

When [Google](/docs/connect/google/) is connected, Calendar shows all calendars visible to the agent's Google account. Each has the swatch chosen in Settings, Calendars, or else Google's color for it, or else one Visor picks and keeps for it. Visor polls them at most every two minutes, and immediately when you sign in or an event is created. Existing Google events are read-only, offering **Open in Google Calendar** and **Do with an agent**.

When creating a new event, **Calendar** can target Visor or any writable Google calendar. Title, time, zone, location, and notes save to Google, while reminders stay in Visor like any [Remind me](#remind-me) setting. Todo and chat links apply to Visor events only.

## Calendar settings

**Settings, Calendars** lists Visor, Home Assistant, and Google calendars with **Show** toggles per calendar and per source. Turning one off hides its events from Calendar, Needs you, and reminders without affecting the [heartbeat](/docs/using/bot/#heartbeat-and-pr-feedback)'s Home Assistant read. **New events go to** picks the default target calendar and falls back to Visor if hidden, removed, or read-only. Changes apply without restart. The iPhone app's **Settings, Calendars** has the same per-calendar and per-source **Show** switches and **New events go to** picker. Hiding a calendar there hides it on every device. The Calendar page's filter button hides it on that iPhone only.

## Reminders in Needs you

Upcoming events and due todos appear at the top of Needs you and notify once each:

- **Timed events** from Visor, Home Assistant, or Google appear from their reminder lead time until 5 minutes after start.
- **All-day events** appear at the start of their first day without notifying unless given an explicit reminder.
- **Open todos** appear at their due time, marked Due and then Overdue the next day, and stay until completed or rescheduled. Todos created more than 10 minutes late or already due at startup show without notifying.

Moving an event or todo's time resets its notification. Reminders cannot be snoozed; complete, reschedule, wait them out, or [dismiss](/docs/using/sidebar-and-needs-you/#dismiss-a-row) them. The `visor` CLI Home view does not read Visor's calendar and omits these rows.

### Remind me

Each event's **Remind me** setting is None, At start, or 5, 10, 15, 30 minutes, 1 or 2 hours, or 1 day before. Non-default leads display a bell icon on the calendar, and None hides the event from Needs you and notifications. Reminders on Home Assistant and Google events are stored locally in Visor and pruned three days after the event.

### Settings

**Settings, Notifications** configures **Default event reminder**, set to 15 minutes by default and applied immediately to events without an override, plus global **Event reminders** and **Todo reminders** notification switches. Needs you still shows rows when switches are off, and each device's bell still controls local delivery.

### Where notifications show

- The Visor iPhone app, plus browsers and Home Screen web apps with **System alerts** on, get alerts even when Visor is closed. See [notifications](/docs/settings/instances/#notifications) for setup.
- The Visor Mac app shows the same alerts as the iPhone, reminders included, in front or not. While you've used that Mac in the last 5 minutes, they skip phone and browser push. See [notifications](/docs/settings/instances/#notifications).
- Browsers without Web Push notify only while Visor is open in the background.
- Across [linked instances](/docs/settings/instances/#link-instances), only the leader sends Home Assistant and Google reminders. When **Sync todos** or **Sync the calendar** is on, followers also hold back reminders for synced Visor todos and events so only the leader fires them. Each instance sends its own Visor reminders when sync is off or if the leader goes offline.
