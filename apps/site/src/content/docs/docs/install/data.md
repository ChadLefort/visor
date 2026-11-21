---
title: Where your data lives
description: Visor's private profile folder, what each file holds, where model sign-ins and skills live, and the ports Visor uses.
---

Visor keeps everything on your machine. Its private profile is `~/.config/visor/`, on macOS and Linux alike, readable only by your user account.

## The profile folder

| Path                  | Contents                                                                   |
| --------------------- | -------------------------------------------------------------------------- |
| `config.json`         | Settings                                                                   |
| `state.sqlite`        | Conversations, sign-ins, connector secrets and favorites                   |
| `credentials/`        | Device sign-in keys, and `tls/` for the LAN certificate                    |
| `uploads/`            | Files attached to messages, other than pictures                            |
| `voice/`              | Whisper's model, Piper voices and recordings                               |
| `memory/`, `scripts/` | The persona, the bot's and each project's memory, scripts                  |
| `AGENTS.md`           | Your global instructions, from Settings, Instructions and subagents        |
| `agents/`             | Your global [subagent definitions](/docs/using/subagents/), if you add any |
| `backend.log`         | The backend's log, rotated to `backend.log.1` after 10 MB                  |

Pictures attached in a composer go with the message. Visor saves other files in `uploads/` as soon as you attach them, up to 25 MB each and ten per message. The message gives Visor their paths. Removing a conversation deletes its files.

Ordinary conversations run without a sandbox, so an agent can read your files like any program you run. A cron with **Run in a sandbox** on can't see the profile folder or model sign-ins. See [the sandbox](/docs/using/agent-tools/#sandbox).

## Outside the profile

| Path                      | Contents                                                     |
| ------------------------- | ------------------------------------------------------------ |
| `~/.pi/agent/auth.json`   | Model sign-ins and API keys, shared with Pi in your terminal |
| `~/.pi/agent/models.json` | Custom providers and models, if you add any                  |
| `~/.pi/agent/agents/`     | Your global subagent definitions                             |
| `~/.agents/skills/`       | Skills, including the ones setup installs                    |
| `~/.local/bin/visor`      | The `visor` link, if you chose **Use in Terminal too**       |

On macOS the desktop app also keeps a copy of your shell environment, which can hold tokens, as one `dev.visor.desktop` item in your login keychain. The app starts the backend with that copy while it reads your shell again. Settings, Background turns it off. See [your shell environment](/docs/settings/desktop/#your-shell-environment) for how a change applies and how to remove it.

`PI_CODING_AGENT_DIR` moves Pi's folder. Visor stores no GitHub or Jira credentials. It uses your `gh` and `jira` logins, and a `JIRA_API_TOKEN` from your shell profile. See [where accounts and secrets live](/docs/settings/machines/#where-accounts-and-secrets-live).

## Ports

| Port               | Used by                                                               |
| ------------------ | --------------------------------------------------------------------- |
| 3141               | The backend, on 127.0.0.1, and over HTTPS when shared on your network |
| 3142               | The demo, `bun run dev:demo`                                          |
| 1455               | The image generation sign-in's callback, while you sign in            |
| A range you choose | Dev servers in worktrees, under Settings, Advanced, **Ports**         |

Settings, Advanced also has the **Listen address**, **Port** and **Browser address**. Changes there need a restart.

## Back up and move

Stop the backend before copying the profile, so the database isn't mid-write. On the new machine, run `bun run setup` from a checkout. It backs up the copied database and asks you to trust the machine as the owner's device. Copy `~/.pi/agent/auth.json` too if you want your model sign-ins.

From a checkout, `bun run profile backup` stops Visor, copies the profile and `~/.pi/agent` into `~/.visor-backups`, and starts Visor again. `bun run profile restore <name>` puts one back and keeps the folders it replaced.
