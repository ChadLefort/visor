# Changelog

Each version's section becomes its GitHub release notes, so write it for the people installing it.

## 0.1.0

The first public release of Visor, an app for working with coding agents side by side. It takes tasks from research to green pull requests, on the model accounts you already have. Mac, Linux and the terminal all show the same chats. It's an early version: expect rough edges, and please report what you find.

Start with the [introduction](https://visor.chadlefort.com/docs/getting-started/introduction/) and [how Visor works](https://visor.chadlefort.com/docs/getting-started/how-visor-works/).

### Installing

- **macOS 27 or newer on Apple silicon.** Open `Visor-0.1.0.dmg` and drag Visor to Applications. The app is signed with an Apple Developer ID and notarized by Apple. See [install on macOS](https://visor.chadlefort.com/docs/install/macos/).
- **Linux on x86-64.** Install the `.deb` on Ubuntu 24.04 or newer, the `.rpm` on Fedora 42 or newer, or the Arch package, then open Visor from your app menu. See [install on Linux](https://visor.chadlefort.com/docs/install/linux/).
- **The terminal.** `Visor-Terminal-0.1.0-macos-arm64.tar.gz`, `-linux-x64.tar.gz` and `-linux-arm64.tar.gz` are Visor without the desktop app, also for a server without a screen. See [install for the terminal](https://visor.chadlefort.com/docs/install/terminal/). The app puts the Linux ones in VMs by itself, the first time you start a chat in one.
- **Wall frame.** `Visor-Frame-0.1.0.apk` is the Android app for a wall photo frame. See [the frame's install steps](https://visor.chadlefort.com/docs/frame/overview/#install-the-app).
- Each download has a `.sha256` beside it, to check with `sha256sum -c`.
- First launch walks you through your profile, a theme, a model sign-in, your tools, projects, Jira and skills. The Mac app adds a step for macOS permissions. You need `git`; `gh` and `jira` are optional, and Visor leaves out its GitHub and Jira pages without them.
- Or [run it from a checkout](https://visor.chadlefort.com/docs/install/from-source/), in a browser, as the Mac app you built yourself, or as an always-on service.

### Tickets and tasks

- A Jira ticket or a local task started from Todos stays in one conversation from research to a green pull request. Manual pauses after each stage for your approval, and Auto continues until it's blocked.
- Each item works in its own worktree, on your computer or in a [VM](https://visor.chadlefort.com/docs/using/vms/#run-a-tickets-worktree-in-a-vm), with its dependencies installed.
- Visor blocks workflow agents from merging a pull request, pushing the default branch or deploying, and they only move a Jira ticket at the handoff. You can merge from the app yourself. Antigravity models run their own shell, which [these limits don't cover](https://visor.chadlefort.com/docs/connect/models/#antigravity).
- Needs you gathers every approval, question and blocker, and finished work archives itself.

### Conversations

- Plain chats, chats in a project's directory or worktree, and side chats with `/btw`. With [devvm](https://devvm.dev) installed, a chat can [run in a Linux VM](https://visor.chadlefort.com/docs/using/vms/), agent and all, with its own copy of the project. Sign in with Claude, ChatGPT or GitHub Copilot, or add an API key, and switch model or thinking level mid-conversation.
- Mention files, models, subagents and linked instances with `@`, run shell commands with `!`, and use the `/` menu for the rest. Replies stream in, and earlier messages load as you scroll up.
- Agents get a browser pane beside the chat, iOS simulators and Android emulators, Mac apps through `agent-desktop`, MCP servers, skills, named subagents and artifacts. [Agent tools and sandboxing](https://visor.chadlefort.com/docs/using/agent-tools/) covers what they can use and how the sandbox and the workflow guard limit them.
- The Mac app splits its window into panes. Chats, files, terminals, the browser and your [Rex](https://www.superlogical.com/rex) sessions sit side by side, in tabs or in windows of their own.
- A chat can [split big work into runs](https://visor.chadlefort.com/docs/using/orchestration/) on the models and machines you pick, and you steer them all from that chat.
- Voice messages and spoken replies, with local speech tools. In the Mac app, **Talk to Visor** opens a voice conversation.

### Code, GitHub and Jira

- A code editor with a file tree, tabs and split panes, language servers, Copilot suggestions, search and replace across files, and Vim keys.
- Review changes against the working tree or the base branch, comment on code, and chat about a pull request.
- Pull request pages with reviews, checks and their logs, re-runs and merging, and lists you filter across repositories.
- The Jira board, with its columns mapped to Visor's stages, plus Todos for local tasks that have no ticket.

### Bot, planning and the home

- Crons on a schedule, a heartbeat, memory for general chats and your own scripts. A cron that reads email or the web can run in a VM, where it reaches only what the VM holds.
- To-dos and a calendar, with Google Calendar and Home Assistant calendars shown beside them.
- Connectors for Discord, Google, Home Assistant, Immich, Beszel, Vaultwarden and Homepage, and a Chrome extension that sends pages and elements to a conversation.
- A wall frame: an Android photo frame as a dashboard for what needs you, the day, photos, cameras and the doorbell, home devices and servers.

### Everywhere else

- The `visor` CLI and its TUI in your terminal: chats, what needs you, worktrees, GitHub, AI usage and dev servers.
- Reach Visor from your phone over the local network, install it there as a web app with notifications, and link instances on several machines.
- Themes for the whole app and its code, shortcuts you can change, and Vim navigation throughout.
