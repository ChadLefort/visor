---
title: Where your data lives
description: Visor's private profile directory, what each file holds, where model sign-ins and skills live, and the ports Visor uses.
---

Visor stores all local data in `~/.config/visor/` on macOS and Linux, readable only by your user account. On Windows, that folder is [in the WSL distro](/docs/install/windows/#where-things-are) Visor runs in.

## The profile directory

| Path                   | Contents                                                                                    |
| ---------------------- | ------------------------------------------------------------------------------------------- |
| `config.json`          | Portable settings. See [settings in your dotfiles](#settings-in-your-dotfiles)              |
| `local.json`           | Machine-specific settings                                                                   |
| `state.sqlite`         | Conversations, sign-ins, connector secrets and favorites                                    |
| `credentials/`         | Device sign-in keys, and `tls/` for the LAN certificate                                     |
| `uploads/`             | Non-image files attached to messages                                                        |
| `chats/`               | Where chats without a project run                                                           |
| `generated-images/`    | Images made by image generation                                                             |
| `vault/`               | The Bitwarden CLI's own data, if you connected Vaultwarden                                  |
| `voice/`               | Whisper's model, Piper voices and recordings                                                |
| `memory/`, `scripts/`  | The persona, bot and project memory, and scripts                                            |
| `AGENTS.md`            | Global instructions from Settings, Instructions and subagents                               |
| `agents/`, `councils/` | Global [subagent definitions](/docs/using/subagents/) and [councils](/docs/using/councils/) |
| `backend.log`          | Backend log, rotated to `backend.log.1` after 10 MB                                         |

Images attach inline to messages; other files save to `uploads/` on attach (10 per message) and delete when the conversation is removed.

Removing a conversation deletes its messages, images and tool output from `state.sqlite`. Its remaining records go the next time Visor starts, and Visor shrinks the file soon after a start once a quarter of it is empty. Backups made earlier still hold it.

Normal conversations run unsandboxed with your user permissions. Chats, tickets and crons that run in a [VM](/docs/using/vms/) can't read the profile directory or model sign-ins.

## Storage

Settings, Storage shows how much space `state.sqlite` uses and what fills it: archived chats, screenshots and messages in open chats, and everything else. The iPhone app doesn't have this page.

- **Remove archived** removes every archived chat that isn't working, like **Remove** on each one. This can't be undone. If one can't be removed, such as a chat in a VM with unsaved work, it stays and the page says why.
- **Remove screenshots** takes the pictures out of open chats. The words stay, but neither you nor the agent can look at the pictures again.
- **Keep screenshots** does the same each hour for pictures older than the days you choose, in every chat, pinned and archived ones too. `0`, the default, keeps them.
- **Largest chats** lists up to five open chats over 1 MB, each with **Remove**.

**Other files** lists what Visor keeps beside the database, such as backups and speech models. Backups share space with your data, so the disk holds less than their size.

## Settings in your dotfiles

`~/.config/visor/config.json` holds portable settings (themes, sidebar layout, new tab sections and favorites, workflows, models, chat cleanup, Jira and notifications) and no secrets (those stay in `state.sqlite`). Visor writes only non-default values.

Machine-specific settings live in `local.json`:

- Listen address, port, browser address and managed port range.
- Clone directory, skills and agents directories, and Jira project directory paths.
- Instance name and badge, linked instances, and lending this Mac's browser pane to them.
- Chrome endpoint, setup completion, error reports and whether to look for new versions.

Mac window appearance and backup settings also stay local in their own files.

`config.json` uses JSON with comments (JSONC), so you can edit it directly or manage it with dotfiles tools like Stow:

```sh
mkdir -p ~/dotfiles/visor/.config/visor
mv ~/.config/visor/config.json ~/dotfiles/visor/.config/visor/
cd ~/dotfiles && stow visor
```

`config.json` may be a symlink to a file you own that others can't modify (group/world-readable git checkouts are fine). Sandboxed chats can't reach it.

- **Live reload.** Manual edits or `git pull` sync to open pages, wall frames and Home Assistant within seconds without restarting (except settings that require a restart).
- **Comments preserved.** UI, CLI and menu changes rewrite only modified keys in place through the symlink, keeping your comments and formatting.
- **Linked appearance.** In a [linked group](/docs/settings/instances/#link-instances), the `appearance` section (theme, custom themes, background, sidebar layout, message sides) syncs automatically with newest-wins resolution. Other sections travel via your dotfiles.
- **Safe on errors.** Visor keeps the last valid settings if `config.json` or `local.json` has a syntax error or a misplaced machine-only key (like `port` in `config.json`), or vanishes briefly during stowing. It logs the file, line and column, and saves no settings until you fix the file. A deleted `local.json` is written back from the last valid settings.

## Outside the profile

| Path                      | Contents                                                                 |
| ------------------------- | ------------------------------------------------------------------------ |
| `~/.pi/agent/auth.json`   | Model sign-ins and API keys, shared with Pi in your terminal             |
| `~/.pi/agent/models.json` | Custom providers and models                                              |
| `~/.pi/agent/agents/`     | Global subagent definitions                                              |
| `~/.agents/skills/`       | Installed and custom skills                                              |
| `~/.local/bin/visor`      | Symlink to `visor`, if **Use in Terminal and add its skill** was enabled |

On macOS, the [web-based app](/docs/install/from-source/#the-web-based-app) you build from source also caches your shell environment in your login keychain under `dev.visor.desktop` ([your shell environment](/docs/settings/desktop/#your-shell-environment)).

Set `PI_CODING_AGENT_DIR` to move Pi's directory. Visor stores no GitHub credentials; it uses your `gh` sign-in. Your Jira login is in `state.sqlite` with the other secrets ([where accounts and secrets live](/docs/settings/machines/#where-accounts-and-secrets-live)).

## Ports

| Port               | Used by                                                               |
| ------------------ | --------------------------------------------------------------------- |
| 3140               | Plain HTTP phone certificate setup page when LAN sharing is enabled   |
| 3141               | The backend, on 127.0.0.1, and over HTTPS when shared on your network |
| 3142               | The demo, `bun run dev:demo`                                          |
| 1455               | The image generation sign-in callback, while signing in               |
| A range you choose | Dev servers in worktrees, under Settings, Advanced, **Ports**         |

Change **Listen address**, **Port** and **Browser address** in Settings, Advanced (requires a restart).

## Backups

Settings, Backups snapshots `~/.config/visor` and Visor's Pi config files (`auth.json`, `models.json`, `models-store.json`, `settings.json`, `mcp.json`, `agents/` and `prompts/`) into `~/.visor-backups`. Pi sessions, packages, caches, `node_modules` in chat folders, `backend.log` and lock files are excluded.

- **Back up now.** Restarts Visor briefly (stopping active replies) to create a manual backup, kept until you delete it.
- **Back up before updates**, or **Back up before each update** on the web and Linux. Automatically backs up on the first launch of a new build, pruning the oldest past **Keep**.
- **Restore.** Restarts Visor with the selected snapshot (including sign-ins, linked instances and certificates) and moves the previous data to `~/.visor-backups/replaced-<time>`. Failed restores roll back automatically.
- **Free space guard.** Skips backups and restores when free space would drop below 1 GB on macOS or 2 GB on Linux.

Backups work in the Mac and Linux apps, the terminal download and a backend started with `bun run backend:start`, but not under `bun run dev`. They use copy-on-write clones where supported. With Visor stopped, run `visor durable restore <name>` (from an installed app or the terminal download) or `bun run profile backup` / `bun run profile restore <name>` (from a checkout).

### Upgrading and downgrading

Some releases migrate `state.sqlite` forward one way. Before opening a profile whose Pi Durable schema or database migrations will advance, Visor always saves a backup in `~/.visor-backups`, even when backups before updates are off. It marks that backup **Before data upgrade**, so **Keep** never deletes it. If that backup cannot be saved, the upgrade still proceeds and Settings, Backups keeps a warning that there is no backup from before the upgrade.

An older build refuses to open data upgraded by a newer Visor instead of corrupting it, and names the newest pre-upgrade backup. To downgrade, stop Visor, install the older build, restore that backup with `visor durable restore <name>` or `bun run profile restore <name>`, and start Visor again.

## Move to another machine

Stop the backend before copying `~/.config/visor` so SQLite isn't mid-write. On the new machine, run `bun run setup` from a checkout to back up the copied database and trust the new device. Without a checkout, set a password on the old machine before you copy, then open Visor on the new one and sign in with it. In the Mac app, click **Sign in with password**, which fills in this Mac as the server. Copy `~/.pi/agent/auth.json` too to carry over model sign-ins.
