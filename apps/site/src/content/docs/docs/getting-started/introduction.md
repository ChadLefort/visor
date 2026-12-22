---
title: Introduction
description: What Visor is, what it runs on, and the shortest path from download to your first chat.
---

Visor is a local development dashboard. It walks a Jira ticket or a todo through Research, Branch, Reproduce, Implement, Validate, Review, Publish and Babysit, with one agent conversation per task. It also has plain chats, projects, a code editor, GitHub and Jira pages, todos, a calendar and scheduled agent work.

Visor's backend keeps your conversations in a private profile directory, uses your own `gh` and `jira` logins, and signs in to the model providers you already pay for. The desktop app is a window onto that backend. Phones and other computers can reach it over your local network once you set a password.

![A ticket's conversation waiting at the Branch stage, with the stage bar, the agent's research, a Start Branch button and the ticket details panel](../../../../assets/screenshots/conversation.webp)

## What you need

- An Apple silicon Mac, or an x86-64 Linux machine (Ubuntu 24.04, Fedora 42, Arch or derivatives).
- At least one model provider account (Claude Code, ChatGPT, GitHub Copilot, or an API key for OpenRouter, Google Gemini, xAI and others).
- `git` (on macOS, run `xcode-select --install` if `git --version` prompts). The GitHub CLI (`gh`) and Jira CLI (`jira`) are optional; without them, Visor hides those pages.

## Get going

1. Install the app on [macOS](/docs/install/macos/) or [Linux](/docs/install/linux/), or [run from source](/docs/install/from-source/).
2. Open Visor and complete the [setup page](/docs/install/first-launch/) (name, theme, model provider, tools, optional Jira, skills and projects).
3. [Start your first chat](/docs/getting-started/first-chat/).

Connect other integrations as needed: [GitHub](/docs/connect/github/), [Jira](/docs/connect/jira/), [Google](/docs/connect/google/), [Home Assistant](/docs/connect/home-assistant/), [Discord](/docs/connect/discord/) or the [Chrome extension](/docs/connect/browser-extension/).

## What Visor won't do

Workflow agents never merge pull requests, push to the default branch or deploy. In Jira they only transition tickets (by default after opening a PR), unless you allow a specific change they ask for. You merge PRs yourself after confirming. See [how Visor works](/docs/getting-started/how-visor-works/) for the full flow and limits.

## Built on

Visor is built on [Pi and Pi Durable](https://github.com/earendil-works/pi) by Mario Zechner and Earendil. Pi Durable is what every conversation runs on. It saves each step, picks up again after a restart, and handles schedules and cancelling.

[VMs](/docs/using/vms/) run on [devvm](https://devvm.dev) by [w3cj](https://github.com/w3cj), and the desktop app uses [Electrobun](https://electrobun.dev). Visor is MIT licensed.
