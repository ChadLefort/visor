---
title: Memory
description: What Visor remembers between conversations, for the bot and for each project, how to switch it off and how the scheduled review works.
---

Memory is short notes Visor keeps between conversations, so a new one starts with what earlier ones learned. Each note is an entry: a paragraph in a Markdown file. Visor adds, replaces and removes entries with its `memory` tool, and you edit them in Settings, Memory.

## Which conversations read what

| Memory          | File                        | Read by                                                                                |
| --------------- | --------------------------- | -------------------------------------------------------------------------------------- |
| About you       | `USER.md`                   | Chats without a project, including Discord, voice and crons without a project          |
| Bot notes       | `MEMORY.md`                 | The same chats                                                                         |
| All projects    | `PROJECTS.md`               | Every project chat, ticket and Board task                                              |
| A project's own | `projects/<name>/MEMORY.md` | That project's chats, tickets and Board tasks, in the project folder and its worktrees |

The files live in `~/.config/visor/memory`. The bot's memory and the projects' never mix: a project conversation doesn't read About you or Bot notes, and a chat without a project doesn't read a project's. Subagents read what the conversation that started them reads.

All of a memory goes into the prompt, so each has a size limit, shown beside it: 1,375 characters for About you and 2,200 for each of the others. When one fills up, Visor merges or removes entries before adding more.

What applies to every conversation and shouldn't change on its own belongs in [your instructions](/docs/settings/settings/#global-instructions) or a repository's `AGENTS.md`, not in memory.

## Switch memory off

Settings, Memory has one switch for memory as a whole and one for each memory. A memory that's off isn't read, Visor can't save to it and the review passes over it. The files stay on disk, so switching it back on brings the entries back. The bot's persona isn't memory and still loads.

## Review on a schedule

Entries go stale: a script is renamed, a folder moves. **Review on a schedule** checks them at the time and on the days you set. It is off until you turn it on, and **Review now** runs one by hand.

A review checks each memory that is on in a chat of its own. A project's entries are checked against its code, and the others against your instructions and each other. A memory whose entries and latest commit haven't changed since the last review is skipped.

Each entry comes back with one of four results:

| Result     | Meaning                                                                        |
| ---------- | ------------------------------------------------------------------------------ |
| Still true | What it says holds                                                             |
| Outdated   | The code or your instructions contradict it, or what it names is gone          |
| Repeated   | A repository's `AGENTS.md`, your instructions or another entry already says it |
| Can't tell | Nothing settles it                                                             |

Outdated and Repeated entries are flagged in Settings, Memory with the reason. You choose: **Keep** it as it is, **Edit** it or **Remove** it. A review never edits or removes an entry. Until you decide, an outdated entry still loads, marked as possibly outdated so the agent checks before relying on it. An entry you kept isn't reviewed again until its text changes.

Reviews count as automatic runs. **Pause automatic runs** and the daily spend cap hold scheduled reviews, as they do crons and the heartbeat. Review now still runs.

A review's chats run in the [sandbox](/docs/using/agent-tools/#sandbox) and only read: they can't change files in the project folder, save memory or push. Each shows under Working while it runs and leaves the sidebar once it finishes without an error or a question. Settings, Memory links to the latest ones.
