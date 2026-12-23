---
title: 'Bot: crons, memory and scripts'
description: Schedule crons, run the heartbeat, give general chats memory and run your own scripts.
---

Bot includes tabs for Crons, Heartbeat, Persona, Voice, and Connectors, covering Discord, Google, Home Assistant, Immich, Beszel, Homepage, and Vaultwarden.

## Schedule a cron

By default, each cron tick starts a new chat in its configured project if one is set. Change **Runs** to append to an earlier chat instead:

- **Continue today's chat.** Reuses one dated chat per day and starts fresh the next day.
- **Continue until resolved.** Reuses the cron's latest unarchived chat across days until it archives.

Turn on **Run in a VM** for a cron that reads mail, web pages or anything else someone else wrote. The whole chat then runs in a VM, away from your files and logins. See [run a cron in a VM](/docs/using/vms/#run-a-cron-in-a-vm).

Scheduled ticks skip if the continued chat is still busy; **Run now** queues behind it without shifting the schedule. Crons support one-off dates, selected days and times, monthly days, or minute and hour intervals, using the creation time zone with daylight saving support.

Clean runs [archive automatically](/docs/using/sidebar-and-needs-you/#archive) so they stay out of Needs you and the Chats and Work lists. Continued chats re-archive after each clean run and reopen when they need you. Enable **Keep finished runs visible** in the cron editor to keep them in the sidebar.

Pi Durable manages schedules across restarts. Missed ticks start late if within one hour or half the interval; otherwise they record as missed. On startup, Visor restarts crons and the heartbeat if repeated crashes previously terminated their schedule.

### Unavailable models

When a cron's saved model is [unavailable](/docs/connect/models/#unavailable-models), Visor falls back to your default model, notes the fallback in the first message, and automatically resumes the saved model once it recovers. The heartbeat and Home Assistant voice behave the same way; continued chats keep their existing model. A cron in a VM can fall back only to [Claude Code's default model](/docs/using/vms/#run-a-cron-in-a-vm).

The first fallback, or any new failure reason, triggers a push notification and a **Needs you** row until you pick another model, delete the cron, or the model recovers. If the default model is also unavailable, the run skips and records the failure.

### Pause and spend cap

**Settings, Workflow** offers **Pause automatic runs** and **Daily spend cap for automatic runs**. While paused or over cap, scheduled crons and heartbeat checks record as **Skipped**. **Run now**, **Check now**, and the `cron` tool's `run` from user-started chats still execute, while a `run` called from a cron or heartbeat respects the limit. Daily spend counts cron and heartbeat chats, plus their subagents and spawned chats, since local midnight. Runs in a VM don't count toward it.

Projectless chats can list, save, run, and delete crons with the `cron` tool. A cron's prompt can ask for a [council](/docs/using/councils/#start-a-council). While its chat waits on a card or a council's pick, scheduled ticks that would continue it skip. Todos and events can also attach live context to crons. See [linked planning and schedules](/docs/using/planning/#schedule-agent-work-explicitly). For jobs reading untrusted input, [run the cron in a VM](/docs/using/vms/#run-a-cron-in-a-vm).

### Find runs

Filter the Crons page by text across name, prompt, script, or project, and by status and scope toggles. **Needs attention**, **On**, and **Off** use OR logic, narrowed by **Discord**, **Scripts**, and **In a project**. **Needs attention** matches enabled crons whose last run failed, missed, or skipped due to a completed or deleted linked source.

The Bot sidebar lists local cron chats under **Needs attention** for approvals, blockers, and failed chats, followed by **Recent runs**. Failed, skipped, and missed runs without a chat stay in the cron card's history.

## Heartbeat and PR feedback

**Bot, Heartbeat** periodically checks tickets, PRs, and calendars within configured hours, posting noteworthy updates to Discord from its daily chat.

When **Fix PR feedback** is enabled, new review comments and failing checks on linked open PRs route once per event to the associated ticket or chat. Only comments from you or GitHub repository owners, members, and collaborators count, excluding review bots, and comments arrive quoted as untrusted data. The agent commits fixes in its worktree, never replies or resolves threads on GitHub, and cannot run `git push` until you reply in the conversation. PRs without a linked conversation are reported as news only.

## General chats and memory

Projectless chats, including Discord, voice, and projectless crons, load persona and memory from `~/.config/visor/memory`:

| File                   | Edited through   |
| ---------------------- | ---------------- |
| `SOUL.md`              | Bot, Persona     |
| `USER.md`, `MEMORY.md` | Settings, Memory |

Visor updates `USER.md` and `MEMORY.md` via `memory` within Hermes size limits and searches past chats via `search_chats`. Default cleanup removes general chats after two days, so durable facts belong in memory.

Project chats and tickets never load personal memory or Home Assistant tools, reading [project memory](/docs/using/memory/) instead. Subagents inherit their parent's scope. General chats run in `~/.config/visor/chats` without `prepare_workspace` or `link`, share Chrome's main profile while project chats and tickets use private browser contexts, and support `/new` in Discord DMs to start fresh.

## Run scripts

Place scripts at the top level of `~/.config/visor/scripts`. They need no exec bit, since the extension picks the runner. Tests are ignored; keep helpers and tests in a subdirectory like `lib`:

| Extension            | Runner  |
| -------------------- | ------- |
| `.ts`, `.js`, `.mjs` | Bun     |
| `.sh`                | bash    |
| `.py`                | python3 |

Scripts run in that directory with a 5-minute timeout, configurable up to one hour on crons, and receive `~/.config/visor/scripts/.env`, `VISOR_SCRIPTS` (the scripts directory), `HASS_URL`, `HASS_TOKEN`, and a 1-hour `GOOGLE_WORKSPACE_CLI_TOKEN`.

A cron pre-run script receives `VISOR_CRON_AT`, plus `VISOR_CRON_MANUAL=1` on **Run now**, and prepends its output to the prompt. Failed scripts still start a chat to report the error; silent scripts skip the run with "Nothing to send". Scheduled ticks skip if an earlier scheduled tick is still running, while **Run now** runs independently. General chats can also call scripts directly via `run_script` with the 5-minute limit.
