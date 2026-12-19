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

## Switch memory off

**Settings, Memory** has a master switch and per-memory switches. Disabled memories are skipped by prompts, saves, and reviews while their files remain on disk. Switching memory off does not disable the bot's persona.

## Review on a schedule

Enable **Review on a schedule** in **Settings, Memory**, or click **Review now**, to audit enabled memories for stale notes. Each enabled memory runs in its own [sandboxed](/docs/using/agent-tools/#sandbox), read-only chat. Project memories check against the repo, while others check against your instructions and each other. Memories whose entries and latest commit have not changed since the last review are skipped.

| Result     | Meaning                                                             |
| ---------- | ------------------------------------------------------------------- |
| Still true | Entry remains accurate                                              |
| Outdated   | Code or instructions contradict it, or its target is gone           |
| Repeated   | Already covered by `AGENTS.md`, your instructions, or another entry |
| Can't tell | Not enough evidence                                                 |

Flagged **Outdated** and **Repeated** entries appear in **Settings, Memory** with **Keep**, **Edit**, and **Remove** buttons. Reviews never modify memory automatically. Until resolved, outdated entries still load with a warning; kept entries are skipped until edited.

Scheduled reviews respect **Pause automatic runs** and the daily spend cap, while **Review now** still runs. Review chats show under Working while active and clear from the sidebar on clean completion.
