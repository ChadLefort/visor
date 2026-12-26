---
title: Introduction
description: What Visor is, what it runs on, and the shortest path from download to your first chat.
---

Visor is an app for working with coding agents side by side. Chats, files, terminals and the browser open beside each other in [panes](/docs/using/panes/). A [workflow](/docs/getting-started/how-visor-works/) can take a ticket or a todo from research to a green pull request, and big work can [split up](/docs/using/orchestration/) across models and machines. It also has a code editor, GitHub and Jira pages, todos, a calendar and scheduled agent work.

Visor's backend keeps your conversations in a private profile directory, uses your own `gh` and `jira` logins, and signs in to the model providers you already pay for. The desktop app is a window onto that backend. Phones and other computers can reach it over your local network once you set a password and turn on [sharing](/docs/settings/instances/#share-on-this-network).

![A ticket's conversation waiting at the Publish stage, with the stage bar, the agent's work, a Start Publish button and the ticket details panel](../../../../assets/screenshots/conversation.webp)

## What you need

- An Apple silicon Mac with macOS 27 or newer, or an x86-64 Linux machine (Ubuntu 24.04, Fedora 42, Arch or derivatives). [Visor for the terminal](/docs/install/terminal/) also runs on arm64 Linux and older versions of macOS.
- On Windows 11, WSL 2, because that's where Visor runs. The [Windows app](/docs/install/windows/) installs WSL if you don't have it. Visor 0.2.0 is the first version with that app.
- At least one model provider account (Claude Code, ChatGPT, GitHub Copilot, or an API key for OpenRouter, Google Gemini, xAI and others).
- `git` (on macOS, run `xcode-select --install` if `git --version` prompts). The GitHub CLI (`gh`) and Jira CLI (`jira`) are optional; without them, Visor hides those pages.

## Get going

1. Install the app on [macOS](/docs/install/macos/), [Linux](/docs/install/linux/) or [Windows](/docs/install/windows/), install [Visor for the terminal](/docs/install/terminal/), or [run from source](/docs/install/from-source/).
2. Open Visor and complete the [setup page](/docs/install/first-launch/) (name, theme, models, tools, projects, optional Jira and skills, plus macOS permissions in the Mac app).
3. [Start your first chat](/docs/getting-started/first-chat/).

Connect other integrations as needed: [GitHub](/docs/connect/github/), [Jira](/docs/connect/jira/), [Google](/docs/connect/google/), [Home Assistant](/docs/connect/home-assistant/), [Discord](/docs/connect/discord/) or the [Chrome extension](/docs/connect/browser-extension/).

## Built on

Visor is built on [Pi and Pi Durable](https://github.com/earendil-works/pi) by Mario Zechner and Earendil. Pi Durable is what every conversation runs on. It saves each step, picks up again after a restart, and handles schedules and cancelling.

[VMs](/docs/using/vms/) run on [devvm](https://devvm.dev) by [w3cj](https://github.com/w3cj), and the Linux and Windows apps use [Electrobun](https://electrobun.dev). Visor is MIT licensed.
