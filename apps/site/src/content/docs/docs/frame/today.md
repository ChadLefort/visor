---
title: Today
description: What needs you, the day's events, your to-dos and what's working, on the wall frame.
---

A tap on the [wall frame](/docs/frame/overview/)'s photos opens Today. A new frame's Today puts Events across the top beside the weather now, with Needs you, To-dos and Working under them. Move or resize them in the [Screens editor](/docs/frame/screens/), or put the same cards on any tab. A tab you arranged before keeps your arrangement.

![Today on the frame: Next up is the Enrichment standup in 24 minutes with the day as a line under it, the weather beside it, and Needs you, To-dos and Working below](../../../../assets/screenshots/frame-today.webp)

- **Events** come from Visor's own calendar, [Home Assistant](/docs/connect/home-assistant/)'s and [Google](/docs/connect/google/)'s, as the Calendar page reads them. With Calendar turned off in the sidebar, there are none. When the card is large enough, it shows the next event big with how soon it starts, the one after it, and the rest of the day as a line.
- **To-dos** shows every open to-do: overdue ones first, oldest first, then today's and upcoming ones by due date, then those without a date in your list's order. Its box checks a to-do off and back on.
- **Working** lists what runs now, and the scheduled jobs grouped by the day they're next on. One due within the hour says how soon in the accent.
- With nothing to show, Needs you, Events and To-dos say so the way the desktop's home does.

With [linked instances](/docs/settings/instances/#link-instances), Needs you and Working also list what waits on you and what runs on the others, each with the instance it's on and that instance's badge.

## What a tap can do

Needs you on the frame offers the actions Visor can take for each row:

| Row                                         | Actions                                    |
| ------------------------------------------- | ------------------------------------------ |
| A stage waiting for approval                | Start the stage, or snooze for an hour     |
| A question with suggested answers           | Send one of the answers, or snooze         |
| A blocked or finished conversation          | Snooze for an hour                         |
| A due to-do                                 | Mark it done, or dismiss it until tomorrow |
| An event about to start, or a model problem | Dismiss it                                 |
| A server down, or a disk past 90% full      | Dismiss it                                 |
| A conversation on a linked instance         | None; answer it on that instance           |

If something changed in Visor since the frame drew it, the frame shows the latest instead of acting. Jira handoffs and pull requests aren't on the frame. They stay in the app.

## Details

- **An event** opens as a card over Today: its time, how soon it starts, where it is, its calendar and its notes. A link in the notes shows only its site, because the frame can't open it and a meeting link can carry its password. Visor leaves out a written passcode, and any row with nothing to say. Close it, or tap outside it.
- **A to-do** opens as a card the same way, with its due day, its notes, whether it repeats and its links, and **Mark done** checks it off from there. A linked chat the frame can show opens its conversation. Other chats and tickets show their titles, and web pages show their sites, since the frame has no browser.
- **A chat on Working or in Needs you** opens its conversation, read only: your messages and Visor's answers with their formatting (headings, bold and italics, lists, quotes, tables, inline code and code blocks), without tools or anything that looks like a secret. A report from a chat Visor handed to a [linked instance](/docs/settings/instances/#link-instances) shows in its place under that instance's name and badge, without its link to the chat there. A badge with a system's logo shows the instance's first letter. Tapping a link opens it in a window with a QR code of its address and the address under it. The frame has no browser, so scan the code with your phone to open it there. A very long address (over about 2,300 characters) shows without a code. Only chats outside every project open. Tickets, project chats, sandboxed chats and scheduled jobs don't open. **Talk about it** hands the chat to a voice satellite. See [Voice](/docs/frame/voice/#talk-about-a-chat).
- **A chat on a linked instance** opens the same way under that instance's badge, read from that instance, which shows only what its own frame would. It has no **Talk about it**, since voice answers only this instance's chats. Answer it on that instance. Both instances need this version of Visor.
- **A weather card** opens the full weather: now, with feels like and the day's high and low; up to six of wind, humidity, the UV index, dew point, pressure, visibility and cloud cover, those Home Assistant reports; the next 12 hours with their rain chances, sunrise and sunset; and the next 7 days.

## Weather

The Weather tab shows Home Assistant's first weather entity: the weather now on its condition's sky with its readings, the next 12 hours and the next 7 days.

![The Weather tab: 48 degrees and partly cloudy with rain likely from 6 PM, wind, humidity, UV index, dew point, pressure and visibility, the next 12 hours with their rain chances and sunrise and sunset, and 7 days of highs and lows](../../../../assets/screenshots/frame-weather.webp)
