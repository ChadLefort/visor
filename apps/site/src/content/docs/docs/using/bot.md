---
title: 'Bot: crons, memory and scripts'
description: Schedule crons, run the heartbeat, give general chats memory and run your own scripts.
---

Bot has tabs for Overview, Crons, Heartbeat, Persona, Voice and Connectors. The iPhone app has no Bot page and keeps Crons, Heartbeat, Persona and Connectors in Settings.

**Overview** shows whether the heartbeat is on watch, what Visor did lately, what runs next and which connectors are on. **Today** has a row for the heartbeat and for each cron that runs today, with a block for every check and run. Point at a block for its time and how it went.

**Connectors** holds what the bot itself uses: [Discord](/docs/connect/discord/), [Home Assistant](/docs/connect/home-assistant/), [Google](/docs/connect/google/) and [Vaultwarden](/docs/connect/more-connectors/#vaultwarden). When one stops working, the tab gets a red mark and the page says why. [Beszel](/docs/connect/beszel/) and [Homepage](/docs/connect/more-connectors/#homepage) are in Settings, Home lab, and [Immich](/docs/connect/immich/) is in Settings, Frame.

## Schedule a cron

Open Bot, Crons and choose **New cron**. While you have none, the page suggests some you can switch on. **Repeats** sets the schedule, and **Post replies to Discord** sends each reply to your home channel or a DM.

By default, each cron tick starts a new chat in its configured project if one is set. Change **Runs** to append to an earlier chat instead:

- **Continue today's chat.** Reuses one dated chat per day and starts fresh the next day.
- **Continue until resolved.** Reuses the cron's latest unarchived chat across days until it archives.

Turn on **Run in a VM** for a cron that reads mail, web pages or anything else someone else wrote. The whole chat then runs in a VM, away from your files and logins. See [run a cron in a VM](/docs/using/vms/#run-a-cron-in-a-vm).

Scheduled ticks skip if the continued chat is still busy; **Run now** queues behind it without shifting the schedule. Crons support one-off dates, selected days and times, monthly days, or minute and hour intervals, using the creation time zone with daylight saving support.

Clean runs [archive automatically](/docs/using/sidebar-and-needs-you/#archive) so they stay out of Needs you and the Chats and Work lists. Continued chats re-archive after each clean run and reopen when they need you. Enable **Keep finished runs visible** in the cron editor to keep them in the sidebar and be notified. An agent that makes a cron for you turns it on for reminders and briefings.

Turn on **Show only the report** for a briefing you read each day. Each run's chat then shows just what the run wrote last, with any voice notes, artifacts and pictures it made. The prompt, the script's output and the tool calls are folded into **Prompt and steps**. A question for you and an error always show. What a cron posts to Discord doesn't change.

Pi Durable manages schedules across restarts. Missed ticks start late if within one hour or half the interval; otherwise they record as missed. On startup, Visor restarts crons and the heartbeat if repeated crashes previously terminated their schedule.

### Unavailable models

When a cron's saved model is [unavailable](/docs/connect/models/#unavailable-models), Visor falls back to your default model, notes the fallback in the first message, and automatically resumes the saved model once it recovers. The heartbeat and Home Assistant voice behave the same way; continued chats keep their existing model. A cron in a VM doesn't fall back: its run fails until the model is back or you pick another.

The first fallback, or any new failure reason, triggers a push notification and a **Needs you** row until you pick another model, delete the cron, or the model recovers. If the default model is also unavailable, the run skips and records the failure.

### Pause and spend cap

**Settings, Workflow** offers **Pause automatic runs** and **Daily spend cap for automatic runs**. While paused or over cap, scheduled crons, heartbeat checks and memory reviews are skipped. **Run now**, **Check now**, and the `cron` tool's `run` from user-started chats still execute, while a `run` called from a cron or heartbeat respects the limit. Daily spend counts cron, heartbeat and memory review chats, plus their subagents and spawned chats, since local midnight. Runs in a VM don't count toward it.

Projectless chats can list, save, run, and delete crons with the `cron` tool. A cron's prompt can ask for a [council](/docs/using/councils/#start-a-council). While its chat waits on a card or a council's pick, scheduled ticks that would continue it skip. Todos and events can also attach live context to crons. See [linked planning and schedules](/docs/using/planning/#schedule-agent-work-explicitly). For jobs reading untrusted input, [run the cron in a VM](/docs/using/vms/#run-a-cron-in-a-vm).

### Find runs

In the Mac app, the magnifying glass on the Crons page searches names and prompts, and the filter button next to it picks **Needs attention**, **On** or **Off**. In the web app the text also matches the script and project, and you can pick several of the three, narrowed by **Discord**, **Scripts**, and **In a project**. **Needs attention** matches enabled crons whose last run failed, missed, or skipped for a reason, such as a completed or deleted linked source, paused automatic runs or an earlier run still going.

The Bot sidebar lists local cron chats under **Needs attention** for approvals, blockers, and failed chats, followed by **Recent runs**. Failed, skipped, and missed runs without a chat stay in the cron's own history. Each row on the Crons page shows its last seven runs as blocks. Click the cron's name, or pick **Runs and details** in its menu, for all of them.

## Heartbeat and PR feedback

**Bot, Heartbeat** periodically checks tickets, PRs, and calendars within configured hours, posting noteworthy updates to Discord from its daily chat.

When **Fix PR feedback** is enabled, new review comments and failing checks on linked open PRs route once per event to the associated ticket or chat. Only comments from you or GitHub repository owners, members, and collaborators count, excluding review bots, and comments arrive quoted as untrusted data. The agent commits fixes in its worktree, never replies or resolves threads on GitHub, and cannot run `git push` until you reply in the conversation. PRs without a linked conversation are reported as news only.

## General chats and memory

Projectless chats, including Discord, voice, and projectless crons, load persona and memory from `~/.config/visor/memory`:

| File                   | Edited through   |
| ---------------------- | ---------------- |
| `SOUL.md`              | Bot, Persona     |
| `USER.md`, `MEMORY.md` | Settings, Memory |

Visor updates `USER.md` and `MEMORY.md` via `memory` and searches past chats via `search_chats`. Each file holds 5,000 characters unless you change its **Memory budget** in Settings, Memory. Default cleanup removes general chats after two days, so durable facts belong in memory. To change that, set **Keep bot chats** in Settings, Workflow, where 0 keeps them.

Project chats and tickets never load personal memory or Home Assistant tools, reading [project memory](/docs/using/memory/) instead. Subagents inherit their parent's scope. General chats run in `~/.config/visor/chats` without `prepare_workspace` or `link`, share Chrome's main profile while project chats and tickets use private browser contexts, and support `/new` in Discord DMs to start fresh.

## Run scripts

Place scripts at the top level of `~/.config/visor/scripts`. They need no exec bit, since the extension picks the runner. Tests are ignored; keep helpers and tests in a subdirectory like `lib`:

| Extension            | Runner  |
| -------------------- | ------- |
| `.ts`, `.js`, `.mjs` | Bun     |
| `.sh`                | bash    |
| `.py`                | python3 |

Scripts run in that directory with a 5-minute timeout, configurable up to one hour on crons, and receive `~/.config/visor/scripts/.env`, `VISOR_SCRIPTS` (the scripts directory), `HASS_URL`, `HASS_TOKEN`, and a 1-hour `GOOGLE_WORKSPACE_CLI_TOKEN`.

A cron pre-run script receives `VISOR_CRON_AT`, plus `VISOR_CRON_MANUAL=1` on **Run now**, and prepends its output to the prompt. Failed scripts still start a chat to report the error; silent scripts skip the run with "Nothing to send". Scheduled ticks skip if an earlier scheduled tick is still running, while **Run now** runs independently. Pressing it again while a run is still starting joins that run. General chats can also call scripts directly via `run_script` with the 5-minute limit.
