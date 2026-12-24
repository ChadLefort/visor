---
title: Memory
description: What Visor remembers between conversations, for the bot and for each project, how to switch it off and how the scheduled review works.
---

Memory stores short notes across conversations as Markdown paragraphs. Agents add, update, and remove entries with the `memory` tool, and you can edit them in **Settings, Memory**.

## Which conversations read what

Memory files live in `~/.config/visor/memory`:

| Memory          | File                               | Read by                                                             |
| --------------- | ---------------------------------- | ------------------------------------------------------------------- |
| About you       | `USER.md`                          | Projectless chats, including Discord, voice, and projectless crons  |
| Bot notes       | `MEMORY.md`                        | Projectless chats                                                   |
| All projects    | `PROJECTS.md`                      | All project chats, tickets, and local tasks                         |
| A project's own | `projects/<name>-<hash>/MEMORY.md` | That project's chats, tickets, and local tasks, including worktrees |

Project memory directories append an 8-character path hash to avoid collisions. Bot memory and project memory never mix. Subagents inherit their parent conversation's memory.

Every enabled memory loads into the prompt with a character budget: 5,000 characters for About you, Bot notes and project memory, and 8,000 for the persona by default. **Settings › Memory › Memory budget** changes each one, from 1,000 to 20,000 characters, and the longest single entry, from 500 to 8,000 characters (1,000 by default). A project can have its own memory budget in its project settings; otherwise it uses the project memory budget. Lowering a budget never deletes text; a file over its budget can shrink but not grow until it fits. When full, Visor merges or drops entries before adding new ones. Static rules belong in [your instructions](/docs/settings/settings/#global-instructions) or `AGENTS.md` rather than memory.

## In a VM

A chat or cron [in a VM](/docs/using/vms/) reads and saves the same memory as it would on your computer:

- **With a project**, it has the project's own memory and All projects. That includes a worktree with its own VM.
- **A cron without a project** has About you, Bot notes and the persona. It can't change the persona, as in any other chat.

The files on your computer are the real ones. Visor gives a VM only the memories its chats may read, with the same budgets and switches, and passes on changes while it's connected. If you edit a file yourself, the VM gets that when its next chat starts or Visor connects to it again.

What a chat in a VM saves comes back as that one entry, so entries saved in both places at once are all kept. If Visor is closed on your computer, the change waits in the VM until Visor connects to it again. Deleting the VM before that loses it. Visor drops an entry that no longer fits the budget here, and one for a memory you switched off in the meantime.

## Switch memory off

**Settings, Memory** has a master switch and per-memory switches. Disabled memories are skipped by prompts, saves, and reviews while their files remain on disk. Switching memory off does not disable the bot's persona.

## Review on a schedule

Turn on **Review on a schedule** in **Settings, Memory** and press **Save**, or click **Review now**, to audit enabled memories for stale notes. The review runs at 03:00 every day unless you set another time or other days. On the iPhone, the switch is behind **Edit**. Each enabled memory runs in its own [sandboxed](/docs/using/agent-tools/#sandbox), read-only chat. Project memories check against the repo, while others check against your instructions and each other. A scheduled review skips memories whose entries and latest commit have not changed since the last review, while **Review now** checks them all.

| Result     | Meaning                                                             |
| ---------- | ------------------------------------------------------------------- |
| Still true | Entry remains accurate                                              |
| Outdated   | Code or instructions contradict it, or its target is gone           |
| Repeated   | Already covered by `AGENTS.md`, your instructions, or another entry |
| Can't tell | Not enough evidence                                                 |

Flagged **Outdated** and **Repeated** entries appear in **Settings, Memory** with **Keep**, **Edit**, and **Remove** buttons. Reviews never modify memory automatically. Until resolved, outdated entries still load with a warning; kept entries are skipped until edited.

Scheduled reviews respect **Pause automatic runs** and the daily spend cap, while **Review now** still runs. Review chats show under Working while active and clear from the sidebar on clean completion.
