---
title: Introduction
description: What Visor is, what it runs on, and the shortest path from download to your first chat.
---

Visor is a local development dashboard. It walks a Jira ticket or a Board task through Research, Branch, Reproduce, Implement, Validate, Review, Publish and Babysit, with one agent conversation per item. It also has plain chats, projects, a code editor, GitHub and Jira pages, to-dos, a calendar and scheduled agent work.

Everything runs on your machine. Visor's backend keeps your conversations in a private profile folder, uses your own `gh` and `jira` logins, and signs in to the model providers you already pay for. The desktop app is a window onto that backend, and phones or other computers can reach it over your local network once you set a password.

![A ticket's conversation waiting at the Branch stage, with the stage bar, the agent's research, a Start Branch button and the ticket details panel](../../../../assets/screenshots/conversation.webp)

## What you need

- A Mac with Apple silicon, or an x86-64 Linux machine running Ubuntu 24.04, Fedora 42, Arch or a close relative.
- An account with at least one model provider: a Claude Pro or Max subscription, ChatGPT, GitHub Copilot, or an API key for OpenRouter, Google Gemini, xAI and others.
- `git`. On a Mac it comes with Apple's command line developer tools: run `xcode-select --install` if `git --version` asks for them. The GitHub CLI (`gh`) and the Jira CLI (`jira`) are optional; without them Visor leaves out its GitHub and Jira pages.

## Get going

1. Install the app: [macOS](/docs/install/macos/) or [Linux](/docs/install/linux/). To build it yourself, see [run from source](/docs/install/from-source/). On a Mac, macOS blocks the first launch until you allow it, because the app isn't signed with an Apple Developer ID or notarized; [open it the first time](/docs/install/macos/#open-it-the-first-time) has the steps.
2. Open it. The [setup page](/docs/install/first-launch/) asks for your name, a theme, a model sign-in, your tools, Jira if you use it, skills and the folder your repositories live in.
3. [Start your first chat](/docs/getting-started/first-chat/).

Then connect what you use: [GitHub](/docs/connect/github/), [Jira](/docs/connect/jira/), [Google](/docs/connect/google/), [Home Assistant](/docs/connect/home-assistant/), [Discord](/docs/connect/discord/) or the [Chrome extension](/docs/connect/browser-extension/).

## What Visor won't do

Workflow agents never merge a pull request, push the default branch or deploy. Their Jira changes are limited to moving a ticket, by default once they hand off a pull request. You can merge from the app yourself, after a confirmation. [How Visor works](/docs/getting-started/how-visor-works/) covers the flow and its limits.

## Built on

Visor runs every conversation on [Pi and Pi Durable](https://github.com/earendil-works/pi), the agent and the durable runtime by Mario Zechner and Earendil. The desktop app uses [Electrobun](https://electrobun.dev). Visor is MIT licensed.
