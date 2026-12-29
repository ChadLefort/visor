---
title: How Visor works
description: The staged flow, Manual and Auto, what blocked means, and the limits every agent works within.
---

Visor keeps each piece of work in a single conversation. Tickets and project todos move through stages inside that conversation, while chats run without stages. You watch, steer, unblock and approve from the same thread.

## The stages

These are the stages in the built-in **Default** workflow. Visor also ships **Research only**, a single read-only stage, and **Quick fix**, with the stages Fix, Check and Publish. Edit them or add workflows in Settings, Workflow stages.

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

Stages are checkpoints inside one agent session, not separate agents. The agent marks each stage completed or blocked. Research can skip Reproduce, and any stage before a pull request is up can finish the work early when no code change is needed. You can also end staged work yourself with **Mark done** in the conversation's `...` menu. From Validate onward the agent can return to an earlier writable stage (starting with Implement) for rework or stacked pull requests.

Workflows define stage order, instructions, verification commands and rules (such as read-only mode or Jira transitions). Jira tickets follow their project key's workflow, and project todos follow their project's workflow ([workflow stages](/docs/settings/settings/#workflow-stages)).

## Manual and Auto

- **Manual.** Pauses after each stage until you approve.
- **Auto.** Advances to the next stage automatically, pausing only on stages you mark **Wait for approval in Auto**.

Both pause when the agent reports a blocker. Opening a pull request needs no extra confirmation beyond approving Publish in Manual mode (or enabling **Wait for approval in Auto** on Publish). Set the default under **Default mode for new tasks** in Settings, Workflow.

## Blocked means "talk to me"

When a stage blocks, reply directly in the conversation to continue that same stage and session (including requesting code changes).

**Stop** halts the current response while keeping the worktree and dev servers running until your next message. **Remove** clears the item from the list and stops its services while leaving files, worktrees and branches on disk.

## Several at once

Multiple items can run concurrently, each with its own session, worktree and ports. An agent can spawn subagents sharing its worktree from your global definitions or `.visor/agents` and `.pi/agents`, and a stage waits for background subagents before finishing.

With Orchestrator enabled, one item can also split into parallel runs that hand work back to it ([splitting work](/docs/using/orchestration/)).

## Chats and projects

Chats share the same composer, checklist, subagents and image tools without stages or approvals:

- **General chats** have no repository and run in their own directory without dev tools (hosting Discord, voice and bot memory).
- **Project chats** work in a registered repository, editing either in your checkout or in a dedicated worktree ([projects and worktrees](/docs/using/projects-and-worktrees/)).

You can move a general chat into a project or convert staged work into a plain chat without losing history.

## The limits

- A workflow ends at a green pull request. Its agents can't merge it, push to the default branch or deploy. In Jira they only transition tickets (by default at Publish and Babysit). For any other Jira change, like a comment or a new ticket, the agent asks you with the exact command, and Visor runs it once if you choose **Allow**.
- Setting dates, linking context or completing todos never starts agent work; agents start only from Start, Send, Run now or an enabled schedule.
- Staged work without a project runs read-only outside your projects and ends after Research.
- Normal conversations run unsandboxed (like Pi in a terminal). Chats, tickets and crons can run in a [VM](/docs/using/vms/) instead, and memory reviews always run sandboxed ([agent tools and sandboxing](/docs/using/agent-tools/#sandbox)).
