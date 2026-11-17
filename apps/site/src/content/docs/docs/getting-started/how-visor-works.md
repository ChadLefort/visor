---
title: How Visor works
description: The staged flow, Manual and Auto, what blocked means, and the limits every agent works within.
---

Visor keeps each piece of work in one conversation. A ticket or Board task moves through stages inside that conversation. A chat is the same conversation without stages. You watch, steer and approve from the same place. When something blocks, you reply and the work moves on.

## The stages

These are the stages of Default, the workflow Visor ships for coding work. Visor also ships Research only, with one read-only Research stage. Change them, or add workflows of your own, in Settings, Workflow stages.

| Stage     | The agent                                                                                             |
| --------- | ----------------------------------------------------------------------------------------------------- |
| Research  | Reads the ticket and repository. Decides whether reproduction and code changes are needed. Read-only. |
| Branch    | Plans the branch name and the services the task needs. Read-only.                                     |
| Reproduce | Gets a worktree with dependencies and services, then confirms the problem.                            |
| Implement | Makes the change.                                                                                     |
| Validate  | Runs checks that cover the change and fixes what they find. CI runs the full suite.                   |
| Review    | Gets an independent review of the full diff and addresses the findings.                               |
| Publish   | Commits, pushes the branch and opens the pull request.                                                |
| Babysit   | Watches CI and review feedback and fixes failures until the pull request is green.                    |

Stages are progress markers and approval points inside one agent session, not separate agents. The agent reports each stage as completed or blocked. Research can skip Reproduce, or finish the item when no change is needed. From Implement onward, the agent can go back to an earlier stage, for example when it missed an acceptance criterion or a ticket ships as stacked pull requests.

You set your workflows in Settings, Workflow stages. Each covers the stages, their order and names, what the agent is told in each, the commands that check the work, and the rules Visor enforces in each, like read-only or where Jira tickets move. A Jira ticket follows its project key's workflow, and a Board task follows its project's. See [workflow stages](/docs/settings/settings/#workflow-stages).

## Manual and Auto

- **Manual** pauses after each stage. You approve to continue.
- **Auto** goes on to the next stage by itself.

Both stop when the agent reports a blocker. Opening the pull request needs no separate approval. In Manual, approving Publish is the go-ahead, and Auto publishes without stopping. Pick the default under **Default mode for new tasks** in setup or Settings, Workflow.

## Blocked means "talk to me"

A blocked stage waits for you. Your reply continues the same stage in the same session. There is no separate retry or resume. If your reply asks for code changes, the agent makes them.

**Stop** ends Visor's current response and leaves the item waiting for you. Its worktree and dev servers keep running, and your next message continues the session. **Remove** takes an item off the list and stops its services. Files, worktrees and branches stay on disk.

## Several at once

Several items can run at once, each with its own session, worktree and ports. Stopping, blocking or approving one never affects another. The agent can start subagents that share its worktree, using your global agent definitions and the project's `.visor/agents` and `.pi/agents` folders. A stage can't end until its background subagents report.

With Orchestrator on, one item can also split into runs, separate conversations that work at the same time and hand their work back to it. See [splitting work](/docs/using/orchestration/).

## Chats and projects

A chat is a free conversation with the same composer, checklist, subagents and images, but no stages or approvals.

- A general chat has no repository. It works in its own folder without development tools. Discord, voice and the bot's memory live here.
- A project is a repository you add once. A project chat edits in the repository folder, or in its own worktree when you ask. See [projects and worktrees](/docs/using/projects-and-worktrees/).

Work can move without losing the conversation. A general chat can move into a project. A chat can go onto the Board as a Backlog card, and starting a card runs the staged flow. A staged item can leave the Board and continue as a plain chat.

## The limits

- Workflow agents never merge a pull request, push the default branch or deploy. In Jira they only move the ticket, by default at Publish and Babysit, and never comment.
- Moving cards, setting dates, linking context and completing to-dos never starts agent work. Agent work starts only from an explicit action: Start, Send, Run now or a schedule you turned on.
- A Board task without a project gets the same agent, read-only outside your projects, and ends with its Research report.
- Ordinary conversations aren't sandboxed, the same as Pi in a terminal. A scheduled cron can opt into a sandbox, and a memory review always runs in one. See [agent tools and sandboxing](/docs/using/agent-tools/#sandbox).
