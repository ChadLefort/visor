---
title: Your first chat
description: Start a chat, pick a model, work in a project and run a ticket or todo through its stages.
---

This guide assumes you finished [setup](/docs/install/first-launch/) and connected at least one [model provider](/docs/connect/models/).

![Home, with the greeting, the Needs you, Today and Todos cards above the composer, and the Needs you list in the sidebar](../../../../assets/screenshots/needs-you.webp)

## Ask something

1. Open **Chats** in the left rail. In the Mac app, ⌘1 does the same and ⌘3 opens **Work**, as long as you have one tab and one pane. With more open, ⌘1 to ⌘9 go to tabs.
2. Type a message in the composer and press Enter (Shift+Enter adds a newline).
3. Click the model name below the composer to change the model or thinking level for the next request.

You can type while Visor is working; sending a message queues it to steer the next step (with **Send now** to interrupt, or **Withdraw** to take it back, which the web calls **Cancel**). The stop button halts the response without ending the conversation.

## Work in a repository

General chats have no repository. To work on code:

1. Open **Work**, click **Add a project** and select a repository directory.
2. Start a project chat and choose **In the directory** (edits your checkout) or **New worktree** (isolates changes).
3. Ask for a change. ⌘G (Ctrl+G on Linux) toggles the Git panel, which the Mac app calls **Changes**. For a terminal, press Ctrl+` on the web or in the Linux app. In the Mac app, click **New pane** (⌘N) and pick **Terminal** ([panes and tabs](/docs/using/panes/)). The code editor is **Code** in the rail.

Type `@` to mention a file, model, subagent or linked instance, or `!` in an empty composer to run a shell command directly ([conversations](/docs/using/conversations/)).

![A ticket's conversation waiting at the Publish stage, with the stage bar, the agent's work, a Start Publish button and the ticket details panel](../../../../assets/screenshots/conversation.webp)

## Run a ticket or todo

Tickets and project todos follow [the stages](/docs/getting-started/how-visor-works/#the-stages) instead of a free chat:

1. Add a todo under **Todos** and link a project with **+ Link**, or open a Jira ticket in **Work** if [Jira is connected](/docs/connect/jira/).
2. Open the todo and click **Start** (**Start in `<project>`** on the web), or click **Start** beside a ticket. It runs where its project does. For a ticket, you can pick another runtime beside **Start**.
3. Research starts. Manual mode pauses for approval after each stage; Auto continues until it needs you.
4. Reply in the conversation whenever a stage blocks.
5. Publish opens the pull request and Babysit watches CI and reviews until green. Merge it yourself from the PR page or GitHub.

## Find what needs you

**Needs you** in the sidebar collects approvals, blockers, completed replies, questions, reminders and GitHub PRs ready to merge or review ([the sidebar and Needs you](/docs/using/sidebar-and-needs-you/)).

Press ⌘P for the command palette, or Space `?` in Vim mode for all keybindings.
