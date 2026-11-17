---
title: Your first chat
description: Start a chat, pick a model, work in a project and run a ticket or todo through its stages.
---

This walkthrough assumes you've finished the [setup page](/docs/install/first-launch/) and signed in to at least one [model provider](/docs/connect/models/).

![Home, with the greeting, the Needs you, Today and To-dos cards above the composer, and the Needs you list in the sidebar](../../../../assets/screenshots/needs-you.webp)

## Ask something

1. Choose **Chat** in the rail on the left, or press ⌘1 (Ctrl+1 off macOS). A new chat opens on Home, with what needs you, today's events and your to-dos above the composer.
2. Type your message in the composer, the box with a question like "What are you working on today?", and press Enter. Shift+Enter adds a line.
3. The status line under the composer shows the model the chat runs on. Select it to pick another model or a thinking level before you send. The choice applies to the next request.

While Visor works, you can keep typing. A message you send then steers it after the current step. Its card offers **Send now** to interrupt, or **Cancel** to take it back. The stop button ends the response, and your next message continues the same conversation.

## Work in a repository

A general chat has no repository. To let Visor read and edit code, use a project:

1. Choose **Projects** (⌘2), then **Add a project** and pick a repository's folder.
2. Start a chat in it. Under **Where Visor edits**, choose **In the folder** to work in your checkout, or **New worktree** to keep your checkout as it is.
3. Ask for the change. Toggle the diff with ⌘G, the terminal with ⌘T in the desktop app, and the code view from the rail.

Type `@` in the composer to mention a file, a model, a subagent or a linked instance. Type `!` in an empty composer to run a shell command yourself. See [conversations](/docs/using/conversations/) for the rest.

![A ticket's conversation waiting at the Branch stage, with the stage bar, the agent's research, a Start Branch button and the ticket details panel](../../../../assets/screenshots/conversation.webp)

## Run a ticket or todo

Tickets and todos started in a project go through [the stages](/docs/getting-started/how-visor-works/#the-stages) instead of a free chat.

1. Open **Todos** and add one with a title and notes, then link a project with **+ Link**. With [Jira connected](/docs/connect/jira/), **Development** (⌘3) lists your tickets too.
2. Choose **Start** on the item: **Start in** and the project's name on the todo, or **Start** on a ticket, where you can pick **Host** or **Dev container** for its worktree beside it.
3. Research starts. In Manual mode Visor pauses after each stage, and you approve to continue. In Auto it keeps going until it needs you.
4. When a stage blocks, it asks you in the conversation. Reply there and the stage continues.
5. At Publish, the agent opens a pull request. Babysit then watches CI and review feedback until it's green. You merge it yourself from the pull request's page, or on GitHub.

## Find what needs you

The sidebar's **Needs you** section lists approvals, blockers, finished answers, questions Visor asked you, reminders and, with GitHub and Jira connected, pull requests to merge or review. It's the place to check first. See [the sidebar and Needs you](/docs/using/sidebar-and-needs-you/).

Press ⌘P for the command palette. With Vim mode on, Space `?` shows every key.
