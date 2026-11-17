# Product contract

Visor is Chad's personal development dashboard. It takes a Jira ticket or local Kanban card through research to a green pull request. The owner watches, steers and approves from one conversation per item.

Success means a ticket flows from Research to Babysit without the owner fighting the tool. When something blocks, the owner replies in the conversation and the work moves on.

## The flow

**Research → Branch → Reproduce → Implement → Validate → Review → Publish → Babysit**

That's the default pipeline. The owner edits it in Settings, Workflow stages: adds, removes, renames and reorders stages, and sets the rules Visor enforces in each. What follows describes the default.

| Stage     | The agent                                                                                             |
| --------- | ----------------------------------------------------------------------------------------------------- |
| Research  | Reads the ticket and repository. Decides whether reproduction and code changes are needed. Read-only. |
| Branch    | Plans the branch name and the services the task needs. Read-only.                                     |
| Reproduce | Gets a worktree with dependencies and services, then confirms the problem.                            |
| Implement | Makes the change.                                                                                     |
| Validate  | Runs checks that cover the change and fixes what they find. CI runs the full suite.                   |
| Review    | Gets an independent review of the full diff and addresses the findings.                               |
| Publish   | Commits, pushes the branch and opens the PR.                                                          |
| Babysit   | Watches CI and review feedback and fixes failures until the PR is green.                              |

Stages are progress markers and approval points inside one primary Pi session, not separate agents or systems. The agent reports each stage as completed or blocked. Research can skip Reproduce, or go straight to completion when no change is needed.

### Returning to an earlier stage

From Implement onward, the agent can return to an earlier stage and repeat the stages after it. Each stage lists the earlier stages it can go back to. This covers missed acceptance criteria and tickets that ship as stacked pull requests. For the next part of a stacked ticket, the agent uses `gh stack` to create a branch on top of the last one.

Going back follows the same mode as moving forward. Manual waits for the owner's approval.

## Manual and Auto

- **Manual** pauses after each stage. The owner approves to continue.
- **Auto** continues to the next stage on its own.

Both modes stop when the agent reports a blocker. Opening the PR needs no separate approval. Approving Publish in Manual is the go-ahead; Auto publishes without stopping.

## Blocked means "talk to me"

A blocked stage waits for the owner. Their reply continues the same stage in the same session. There is no separate retry, resume or "request changes" path. If the reply calls for code changes, the agent makes them. From Reproduce onward, it can edit in any stage.

### Stop and Remove

In every conversation, Stop ends Visor's current response and leaves the item waiting for the owner. Its worktree and dev servers stay running. The owner's next message continues the same session.

Remove takes an item off the list and stops its services. Files, worktrees and branches stay on disk.

## Concurrency

Several items can run at once, each with its own session, worktree and ports. Stopping, blocking or approving one never affects another.

The primary agent decides whether to use subagents. They share its worktree and use Visor's global agent definitions, in the profile's `agents` folder and `~/.pi/agent/agents`, together with the project's `.visor/agents` and `.pi/agents` definitions. Project definitions override global ones of the same name, and Visor's folder overrides Pi's at each level. The primary can wait for an answer or let a subagent work in the background and read its report as a message. A stage cannot end until its background subagents report.

Work that needs its own conversation can split off into a new chat linked to the same ticket.

### Splitting work

Work can split into runs that work at the same time. The conversation that starts them is the orchestrator, and the owner steers every run from it. Each run is an ordinary conversation with its own worktree and branch. Nothing starts until the owner presses Start. A chat starts runs whenever the owner asks and stays a chat. Each run stops after the stage its line names, and the owner can take a run further or stack several runs' branches in one more run. With Orchestrator on, a ticket or Board task splits through its workflow's split lane, and the orchestrator brings the runs' work together and finishes it as one change. A run can't split, so there are two levels only. Orchestrator is off by default.

## What the owner sees

The current stage, what the agent is doing, any blocker and the owner's next action. Logs, tool output and evidence stay one disclosure away.

## Boundaries

- Workflow agents must not merge a PR, push the default branch or deploy. Their Jira changes are limited to moving the ticket at Publish and Babysit, never commenting on it.
- Moving or reprioritizing cards, setting dates, linking context and completing to-dos never starts agent work. Completing a to-do does not finish or cancel a linked conversation.
- A Kanban card without a project gets the same agent as a ticket, read-only outside the projects. It ends with its Research report.
- Development and tests use temporary repositories, scripted providers and fixture servers, never paid models, real credentials or workplace services.

## Chat

Chat is a free conversation with the same composer, checklist, subagents and images, but no stages or approvals.

- General chats have no repository. Each works in its own folder without development tools. Discord, voice and the bot's memory live here.
- Projects are repositories added once. A project chat edits in the repository folder, or in its own worktree when asked.
- When the agent links a Jira ticket or pull request, its details, checks, diff and review appear just as they do for a ticket.

### Moving work without losing the conversation

- A general chat can move into a project.
- A chat can go onto the Board as a Backlog card linked back to it.
- Starting a card runs the staged flow.
- A staged item can leave the Board and continue as a plain chat in its folder or worktree.

## To-dos and calendar

Todos are lightweight items, separate from Board cards: a title, notes, a due date, a repeat and completion. Agent work backs a todo only when the owner presses Start, which runs its linked ticket, its project's staged work or a chat on this instance, or through an agent schedule. Calendar shows local events, due todos, snoozed conversations at their wake time and enabled agent schedules, plus Home Assistant's calendars, read-only, when it's connected. It works without an external calendar connector. Events about to start and due todos lead Needs you and notify once.

To-dos and events link to conversations and to each other. Agents read their current linked notes as untrusted context, not instructions. Images and whole transcripts are not copied into planning context.

The owner can explicitly schedule a new agent conversation once or repeatedly through the existing durable cron scheduler. Scheduling from a to-do or event fills in that source as context and starts with the schedule off. Ordinary planning edits do not turn it on. Missing sources or completed to-dos skip future runs with a recorded reason. See [To-dos and calendar](https://visor.chadlefort.com/docs/using/planning/).

## Non-goals

- A generic agent queue or orchestration framework. Splitting work is one conversation the owner steers, and its runs are ordinary conversations.
- A second recovery or permission system on top of Pi Durable. Pi Durable owns execution state, checkpoints and cancellation.
- Proof bookkeeping, such as receipts, evidence lineage or attestations, beyond what the owner needs to see.
- Ticket creation as the main workflow. Jira is the primary source.
