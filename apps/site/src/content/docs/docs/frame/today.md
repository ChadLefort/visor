---
title: Today
description: What needs you, the day's events, your todos and what's working, on the wall frame.
---

Tapping the [wall frame](/docs/frame/overview/)'s photos opens the first tab, which is Today until you reorder the tabs. By default Today shows Events and current weather across the top, with Needs you, Todos and Working below. Rearrange or place these cards on any tab in the [Screens editor](/docs/frame/screens/).

![Today on the frame: Next up is the Enrichment standup in 24 minutes with the day as a line under it, the weather beside it, and Needs you, Todos and Working below](../../../../assets/screenshots/frame-today.webp)

- **Events.** Headed **Today** on the frame, or **Next up** on larger cards. Combines up to 12 events from Visor, [Home Assistant](/docs/connect/home-assistant/) and [Google](/docs/connect/google/) calendars (empty if Calendar is turned off in the sidebar). Larger cards highlight the next event with a countdown, the following event and a day timeline.
- **Todos.** Lists up to 12 open todos ordered by overdue (oldest first), today and upcoming by due date, then undated items in list order (empty if Todos is turned off in the sidebar). Tap checkboxes to toggle completion.
- **Working.** Lists up to six rows, active runs first and then upcoming scheduled jobs grouped by day, highlighting jobs due within the hour.

With [linked instances](/docs/settings/instances/#link-instances), Needs you and Working include items from linked instances tagged with their instance badge.

## What a tap can do

| Row                                                            | Actions                                    |
| -------------------------------------------------------------- | ------------------------------------------ |
| A stage waiting for approval                                   | Start the stage, or snooze for an hour     |
| A question with suggested answers                              | Send one of the answers, or snooze         |
| A blocked or finished conversation                             | Snooze for an hour                         |
| A due todo                                                     | Mark it done, or dismiss it until tomorrow |
| An event about to start, or a model problem                    | Dismiss it                                 |
| A server down, a disk past 90% full, or an unhealthy container | Dismiss it                                 |
| A conversation on a linked instance                            | None (answer it on that instance)          |

If state changed on Visor since the frame rendered, the frame refreshes instead of acting. Jira handoffs and pull requests stay in the Visor app.

## Details

- **Events.** Tap to open an overlay with time, countdown, location, calendar and notes. Links show only their domain (hiding meeting URLs and passcodes).
- **Todos.** Tap to open due date, notes, recurrence, links and **Mark done**. Linked non-project chats open directly; other chats, tickets and web pages show titles or domains.
- **Local chats (Working or Needs you).** Non-project chats open read-only with their last 30 messages formatted, stripping tools and secrets. Reports delegated to a [linked instance](/docs/settings/instances/#link-instances) appear inline under that instance's badge. Tapping a link opens a QR code for your phone (omitted for URLs over ~2,300 characters). Tickets, project chats, sandboxed chats and scheduled jobs do not open. Tap **Talk about it** to continue on a voice satellite (see [Voice](/docs/frame/voice/#talk-about-a-chat)).
- **Linked-instance chats.** Open read-only under that instance's badge when both instances run a compatible Visor version. **Talk about it** is unavailable because voice only serves the local instance.
- **Weather card.** Opens current conditions, feels-like, high/low, up to six Home Assistant readings (wind, humidity, UV index, dew point, pressure, visibility, cloud cover), 12-hour forecast with rain chance and sunrise/sunset, and 7-day outlook.

## Calendar

The Calendar tab shows events, due todos, snoozed chats and cron runs by **Month**, **Week** or **Agenda**. Tap the title to jump to a date, **Filter** to hide kinds, calendars or schedules on that frame, and an item for its details. The button at the top right hides the panel with the picked day. Only the Android app draws the calendar. The web version shows a note in its place.

## Weather

The Weather tab displays Home Assistant's first weather entity with current conditions, readings, 12-hour forecast and 7-day outlook.

![The Weather tab: 48 degrees and partly cloudy with rain likely from 6 PM, wind, humidity, UV index, dew point, pressure and visibility, the next 12 hours with their rain chances and sunrise and sunset, and 7 days of highs and lows](../../../../assets/screenshots/frame-weather.webp)
