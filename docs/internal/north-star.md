# Product contract

Visor is Chad's personal development dashboard. Work starts from a Jira ticket or todo and progresses from research to a green pull request, with the owner monitoring, steering, and approving from one conversation per item.

A ticket should move from Research to Babysit without friction; when blocked, one owner reply unblocks it and resumes work.

## The flow

**Research -> Branch -> Reproduce -> Implement -> Validate -> Review -> Publish -> Babysit**

Owners can add, remove, rename, reorder, and configure rules for stages in Settings > Workflow stages. The default pipeline:

| Stage     | Agent role                                                                                 |
| --------- | ------------------------------------------------------------------------------------------ |
| Research  | Reads the ticket and repo; decides if reproduction and code changes are needed (read-only) |
| Branch    | Plans branch name and required services (read-only)                                        |
| Reproduce | Prepares worktree, installs deps, starts services, and confirms the bug                    |
| Implement | Writes the change                                                                          |
| Validate  | Runs targeted checks and fixes issues (CI runs the full suite)                             |
| Review    | Gets an independent diff review and addresses findings                                     |
| Publish   | Commits, pushes, and opens the PR                                                          |
| Babysit   | Watches CI and review feedback, fixing failures until green                                |

Stages are progress markers and approval gates inside one primary Pi session, not separate agents. The agent marks each stage completed or blocked; Research can skip Reproduce or finish immediately if no change is needed.

### Returning to an earlier stage

From Validate onward, the agent may jump back to an allowed earlier stage (as far back as Implement) and replay subsequent stages. This handles missed acceptance criteria and stacked PRs (using `gh stack` to branch atop the prior PR). Jumping back obeys the active mode, pausing for approval in Manual.

## Manual and Auto

- **Manual** pauses after each stage for owner approval.
- **Auto** advances automatically, pausing only before a stage set to wait for approval in Auto.

Both modes stop on blockers. PR creation needs no extra gate, because approving Publish in Manual authorizes publishing and Auto publishes without pausing unless Publish waits for approval.

## Blocked means "talk to me"

A blocked stage waits for the owner's next message, continuing the same stage in the same session with no separate retry or "request changes" flow. From Reproduce onward, the agent can edit code in any stage if requested.

### Stop and Remove

- **Stop** halts the current turn and leaves the item waiting while keeping its worktree and dev servers running; the next message resumes the session.
- **Remove** (**Delete local task** for a local task) takes the item off the list, stops its services, and deletes its artifacts and conversation history. Files, worktrees, and branches stay on disk. In a VM, the item's worktree goes, its commits stay in a branch on this computer, and a VM made for it alone goes with the last item that uses it.

## Concurrency

Multiple items run in parallel with isolated sessions, worktrees, and ports; actions on one never affect another.

The primary agent spawns subagents when useful, sharing its worktree. Agent definitions load from the profile `agents` directory, `~/.pi/agent/agents`, project `.visor/agents`, and project `.pi/agents` (project overrides global; Visor overrides Pi at each level). Subagents can run synchronously or in the background (reporting back as messages); a stage cannot complete until background subagents report.

Work needing its own thread can split into a new chat linked to the same ticket.

### Splitting work

A conversation can act as an orchestrator, spawning parallel runs (ordinary conversations with their own worktrees and branches) that never start until the owner clicks Start.

- Plain chats can launch runs on demand and remain chats; each run stops at its configured stage and can be advanced further or stacked in a follow-up run.
- With **Orchestrator** enabled (off by default), a ticket or local task splits via its workflow's split lane and merges results into one change.
- Runs cannot spawn sub-runs (two levels max).

## What the owner sees

Current stage, active work, blockers, and next owner action sit front and center. Logs, tool output, and evidence stay one disclosure away.

## Boundaries

- Workflow agents cannot merge PRs, push the default branch, or deploy. On their own, Jira mutations are limited to stage transitions at Publish and Babysit, never comments. Any other Jira change waits for the owner to allow that exact change, which Visor then makes once.
- Setting dates, linking context, or completing a todo never starts, finishes, or cancels agent work.
- Local tasks without a project run read-only outside projects and end after Research.
- Dev and tests use temp repos, scripted models, and fixture servers, never paid models, live credentials, or workplace services.

## Chat

Free-form conversations share the composer, checklist, subagents, and images without stages or approval gates:

- **General chats** have no repo, run in their own directory without dev tools, and host Discord, voice, and bot memory.
- **Project chats** edit in a registered repo directory, or in a dedicated worktree when requested.
- Linking a Jira ticket or PR shows its details, checks, diff, and review just like a ticket item.

### Moving work without losing the conversation

- General chats can move into a project.
- Todos started in a project run as staged local tasks.
- Staged items can continue as plain chats in their directory or worktree.

## Todos and calendar

Todos hold a title, notes, due date, repeat rule, and completion flag. Agent work starts only when the owner clicks Start (launching a linked ticket, project task, or local chat) or via an enabled schedule.

Calendar displays local events, due todos, snoozed conversations at wake time, enabled agent schedules, read-only Home Assistant calendars, and Google calendars when Google is connected, where new events can go to a writable one. Upcoming events and due todos lead Needs you and notify once.

Todos and events link to conversations and each other. Agents read linked notes as untrusted context (never copying images or full transcripts). Owners can schedule one-off or recurring agent chats via the durable cron scheduler; schedules created from a todo or event prefill context and start disabled. Missing sources or completed todos skip future runs with a logged reason ([Todos and calendar](https://visor.chadlefort.com/docs/using/planning/)).

## Non-goals

- A generic agent queue or orchestration framework (splitting is one owner-steered conversation launching normal conversations).
- A parallel recovery or permission layer around Pi Durable (Pi Durable owns state, checkpoints, and cancellation).
- Proof bookkeeping (receipts, evidence lineage, attestations) beyond what the owner needs.
- Ticket creation as the primary workflow (Jira remains the source).
