---
title: 'Bot: crons, memory and scripts'
description: Schedule crons, run the heartbeat, give general chats memory and run your own scripts.
---

Bot has tabs for crons, persona and connectors. Connectors include Discord, Google, Home Assistant, Homepage and Vaultwarden.

## Schedule a cron

Crons start a new chat for each run, in a project if one is named. The cron's **Runs** option can instead send each run as the next message in an earlier chat:

- **Continue today's chat** keeps one chat per day, titled with the date. A new day starts a new chat.
- **Continue until resolved** continues the cron's latest chat while it's still in the sidebar, even from an earlier day. Once that chat archives, the next run starts a new one.

A scheduled run that would continue a chat still working on the last run is skipped. Run now waits behind it instead.

Schedules support:

- Once, at a date and time.
- Selected days at one or more times.
- Monthly, on a day.
- Every few minutes or hours.

Times use the zone in which the cron was created and handle daylight saving changes. Each cron links its runs to their chats. Run now starts a run without moving the schedule.

A run that finishes with no error, blocker, approval or question [archives itself](/docs/using/sidebar-and-needs-you/#archive), so clean runs stay out of Needs you and Recent. A continued chat archives the same way after each run, so it comes back when its latest run needs you. Turn on **Keep finished runs visible** in the cron's editor to leave its runs where they are. The Bot sidebar still lists archived runs under their cron.

Pi Durable's scheduler waits for each run and resumes schedules after restarts. A run due while Visor was off starts late if within an hour, or half the interval. Otherwise Visor records it as missed.

Pi Durable ends a schedule that was cut off too many times in a row, for example by repeated crashes during a run. Visor starts such a cron, and the heartbeat, again when the backend starts, including one cut off by the run just before.

### Unavailable models

When a cron's model is [unavailable](/docs/connect/models/#unavailable-models), its run starts on your default model instead, and the chat's first message says so, like "Ran on Claude Opus 5.5 because GPT-6 Luna is unavailable: OpenAI refused it (subscription)." The cron keeps its saved model, so it goes back once that model works again. The heartbeat and Home Assistant voice do the same. Discord chats and Jira tickets start on the default model anyway, so they only need it to run.

The first fallback for a cron or source sends a push notification, and so does a new reason, but the same fallback on later runs does not. A **Needs you** row stays until you pick another model there or the old one works again, and opens the cron, the heartbeat, Connectors for voice, or Settings, Models. Deleting the cron clears it too.

If the default model is unavailable too, the run doesn't start. Its history shows why, with a notification and a Needs you row. A run on a model that hasn't failed before still tries it. A refusal then marks the model, and later runs fall back. A run that continues an earlier chat stays on that chat's model.

### Pause and spend cap

Settings, Workflow has **Pause automatic runs** and a **Daily spend cap for automatic runs**. While paused, or once the cost of today's cron and heartbeat chats reaches the cap, scheduled cron runs and heartbeat checks skip. The cron's history and the heartbeat's recent checks show each one as Skipped with the reason. Run now and Check now still run, and so does `cron_run` from a chat you started. A cron or heartbeat chat that asks for `cron_run`, or a chat one of them started, is held like a scheduled run. The cap counts chats started since local midnight, including their subagents and the chats they start. Chats your own chats start are your work and don't count.

Chats without a project can manage crons through `cron_list`, `cron_save`, `cron_run` and `cron_delete`. Save creates a cron or changes only supplied fields, including switching it off and where its runs go. You can ask Visor on Discord for a recurring reminder.

To-dos and events can attach current source context to a schedule. Their scheduling form starts off, and ordinary dates and links run nothing. Completed to-dos or unavailable sources skip a linked run with a recorded reason. See [linked planning and schedules](/docs/using/planning/#schedule-agent-work-explicitly).

For jobs reading untrusted content, review [sandbox boundaries](/docs/using/agent-tools/#sandbox).

### Find runs

The Crons page filters by name, prompt, script or project. Option filters include Needs attention, On, Off, Discord, Scripts and In a project, and several can be on at once. Needs attention, On and Off show any of those chosen. Discord, Scripts and In a project narrow them, so On and Scripts shows enabled scripts. Needs attention means enabled with a failed or missed last run, or one skipped because its linked to-do or event is gone or completed.

The Bot sidebar shows this instance's cron conversations. Approvals, blocked chats and failed runs with a chat appear under Needs attention, followed by Recent runs newest first. Search and filters narrow these rows, and selecting one opens the existing chat in Chat or Projects.

Rows show the cron name, recorded run time and conversation status. Chats no longer in retained run history show their actual creation time. Failed, skipped and missed runs without chats stay in the cron card's history, not the sidebar. Schedule controls remain on the Crons page.

## Heartbeat and PR feedback

Bot, Heartbeat checks tickets, PRs and your calendar a few times an hour within chosen hours. Its day chat sends Discord messages when it judges something worth reporting.

With **Fix PR feedback** enabled, pending review comments and failing checks on linked open PRs go to the associated ticket or chat, once per new comment or failure. Only comments from you and from people GitHub lists as the repository's owner, members or collaborators count. They reach the conversation quoted as data, because on a public repository anyone can comment and the conversation works unattended with a shell. A review bot's comments don't count for the same reason. The conversation fixes what it can in its worktree and commits.

It cannot push until you reply in that conversation. The guard blocks `git push` and the header says Push waits for you. It does not reply to or resolve anything on GitHub. The heartbeat only reports PRs without a linked conversation as news.

## General chats and memory

Projectless chats, including Discord, voice and cron chats, receive persona and memory from `~/.config/visor/memory`:

| File                   | Edited through                                                |
| ---------------------- | ------------------------------------------------------------- |
| `SOUL.md`              | Bot, Persona                                                  |
| `USER.md`, `MEMORY.md` | Settings, Memory; individual entries can be edited or removed |

Visor updates `USER.md` and `MEMORY.md` with its `memory` tool within Hermes's size limits. `search_chats` finds details in recent chats. Default cleanup removes these chats after two days, so lasting information belongs in memory.

Project chats and ticket workflows never load this memory or Home Assistant tools. They read their project's memory instead: see [memory](/docs/using/memory/). Subagents inherit these capabilities from the conversation that started them. A general chat's subagents receive its personal tools and prompt sections. Project and ticket subagents don't. Cron and Discord chats follow the same rule, based on whether they have a project.

General chats work in `~/.config/visor/chats`, outside projects. They do not receive `prepare_workspace`, `list_services` or `link`, but keep a terminal that can reach your servers. Older general chats move into this folder at startup. Move a chat into its project to work on a repository.

Every conversation's browser can reach any site. General chats use Chrome's shared profile so sign-ins carry across chats. Project chats and tickets each receive a private browser context. `/new` in a Discord DM starts a fresh chat.

## Run scripts

Scripts live at the top level of `~/.config/visor/scripts`. Visor recognizes `.ts`, `.js`, `.sh` and `.py` files except tests. Keep helpers and their tests in a subfolder such as `lib`.

| Extension    | Runner  |
| ------------ | ------- |
| `.ts`, `.js` | Bun     |
| `.sh`        | bash    |
| `.py`        | python3 |

Scripts stop after five minutes, or a cron's own limit of up to an hour. They run in that folder. Their environment includes the folder's `.env`, plus `HASS_URL` and `HASS_TOKEN` from Home Assistant and `GOOGLE_WORKSPACE_CLI_TOKEN`, a Google access token lasting up to an hour.

A cron can name a script to run before its prompt. `VISOR_CRON_AT` contains the due time, and Run now also sets `VISOR_CRON_MANUAL=1`. Script output appears before the prompt, like a Hermes pre-run script. Run now starts its own chat, or continues the cron's chat, even while another run is preparing. Visor skips scheduled ticks while a previous scheduled run is still running.

A failed script still starts a chat with the error for Visor to report. A script that prints nothing skips the run, adds nothing to a continued chat and records Nothing to send. General chats can also invoke scripts with `run_script`, which keeps the five-minute limit.
