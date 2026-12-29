---
title: Splitting work
description: Start runs from a chat, or split a ticket or local task into runs that work at the same time, steer them from one conversation and bring their work back together.
---

A conversation can split work into parallel child conversations called runs. The parent conversation is the orchestrator where you steer every run, read reports, and answer their questions.

Two modes exist:

- **From a chat.** Any chat can start runs on request with Orchestrator on or off. The chat stays a chat, each run stops after its chosen stage and reports back, and you can carry runs further or stack their branches later. See [runs from a chat](#runs-from-a-chat).
- **From a ticket or local task.** Staged work splits at its first stage and moves through its workflow's [split lane](#the-split-lane) to combine every branch into one change. Requires Orchestrator on.

## Turn on Orchestrator

Orchestrator is off by default. Flip **Orchestrator** in **Settings, Advanced** to add a [split lane](/docs/settings/settings/#the-split-lane) to every workflow so tickets and local tasks can split. Chats do not need this setting.

## Ask for runs

Agents propose runs only when you ask or confirm. If work splits naturally, the agent may offer a suggested reply asking whether to split.

- **Chats.** Ask in plain words, such as "start a run for the API part and one for the page". The agent calls `run` with `start`, and the chat stays unstaged.
- **Tickets and local tasks.** Ask during the first stage, Research by default. The agent reports the stage with `split: true`, moving into the split lane. In Manual mode, Visor pauses for approval before Split without starting any runs yet.

Staged work cannot split past its first stage or while Orchestrator is off. Sandboxed chats, [memory reviews](/docs/using/memory/), and chats Visor started can never start runs. Once split, staged work shows an **Orchestrator** badge in the web app.

## The split card

Proposed runs appear in a card above the composer. The Mac and iPhone apps first show a bar there that says **Runs ready to start** or **A split is ready to start**. Press **Review** on it to open the card. Each line configures one run:

- **Title** and **Brief**, folded by default. Runs see only this brief, not the orchestrator's transcript.
- **Project**, defaulting to the orchestrator's project.
- **Workflow**, chosen from **Project's workflow**, **Chat** for an unstaged chat, or a named workflow.
- **Stops after**, shown in chats only. See [where a chat's run stops](#where-a-chats-run-stops).
- **Model**, defaulting to the conversation's model. If you pick another one with several thinking levels, you can set the level too.
- **Instance**, shown when linked to other instances or when this computer has a [VM](/docs/using/vms/). See [runs on other instances](#runs-on-other-instances).

Use **Add a part** to append up to 12 lines, or remove lines down to one. Edits save and validate immediately. Nothing starts until you press **Start**, which says how many, like **Start 2 runs** in a chat or **Start 2 conversations** on a ticket; Auto mode and stage approvals never auto-start splits. If the agent updates the proposal before you click, Start asks you to review the updated lines first.

Pressing Start launches each run, moves staged work from Split to Run, and marks any run that could not launch as **Failed** in the Runs panel.

## Runs

Each project run gets its own conversation, worktree, and branch. Ticket run branches use the ticket key and part name like `PROJ-123-api`; chat and local task branches use words from the title plus four key characters like `test-split-runs-f8ff-api`. Only committed changes return. Runs of a ticket or chat in a VM [run in the same VM](/docs/using/vms/#split-and-remove-a-ticket), each in its own folder. A run for another project that runs in a VM can't start on this computer, so pick that VM as its **Instance**.

Staged runs execute in Auto mode under the line's workflow, falling back to the project's or orchestrator's workflow, while projectless chat runs use Research only. Ticket and local task runs execute through the stage configured in **A run hands back after**, such as Branch, Reproduce, Implement, and Validate in Default, and never publish PRs or move Jira tickets. Chat runs stop at [their configured stage](#where-a-chats-run-stops).

Lines set to **Chat** run without stages in a new worktree or directory and hand back when their turn ends without a question.

Runs can use subagents and inherit the orchestrator's guard rules, but cannot split or start chats. In the web app, each run's header links back to its orchestrator. In the Mac app, you find the run under its orchestrator in the sidebar.

## Steer the runs

### The Runs panel

In the web app, the Runs panel sits at the top of the progress block above the composer. In the Mac and iPhone apps, **Runs** is a section in **Details** and in the checklist, which opens when you click the conversation's title. ⌘⇧C opens the checklist on the Mac too.

![A chat in the web app whose three runs are working: the Runs panel above the composer lists each with its workflow and Review as the stage it stops after, and Add a run beside the heading](../../../../assets/screenshots/runs.webp)

The panel shows each run's status, title, current stage, differing project, linked instance badge when linked, and for chats its workflow and stop stage. Click a title to open the run.

| Status                                                           | Means                                                    |
| ---------------------------------------------------------------- | -------------------------------------------------------- |
| Working                                                          | The run is active.                                       |
| Asks a question, Needs your approval, Is blocked or Hit an error | The run is waiting on you.                               |
| Handed back                                                      | The run finished its assigned stages.                    |
| Stopped                                                          | You or the agent stopped it; existing work stays intact. |
| Failed                                                           | It failed to start or continue.                          |
| Moved to Studio                                                  | A new run on Studio took over from its branch.           |

Use a run's menu for **Open**, **Move to another instance**, **Stop** while working or waiting, and **Carry on** on handed-back chat runs. On the iPhone, **Carry on** is a button beside the run. **Stop** acts immediately without confirmation and counts the run as settled.

**Add a run** prefills `"Add a run: "` in the composer so the agent can propose additional runs. Staged work accepts new runs during Split and Run; chats accept them anytime.

### Reports and questions

Every run state change posts its latest answer to the orchestrator as a report with an **Open this run** link. Wait reports and the final settling run wake the orchestrator for a turn; intermediate reports join context silently.

Answer a run's question or approval directly in the orchestrator so the agent forwards it by calling `run` with `message`, or open the run directly. Your message counts as your word in that run once, so a run can start a [council](/docs/using/councils/) you asked for or apply the changes you picked. Messaging a handed-back run returns it to its first write-capable stage. Stopped runs reject orchestrator messages; reply in the run's own conversation to resume it.

### Needs you and the sidebar

Runs never appear in Needs you or send notifications on their own. While a run waits, the orchestrator appears in Needs you instead. In the sidebar, runs nest under their orchestrator. See [runs in the sidebar](/docs/using/sidebar-and-needs-you/#runs).

## Runs from a chat

A chat starting runs stays unstaged and needs no Orchestrator toggle. Runs appear in the [Runs panel](#the-runs-panel) and send [reports and questions](#reports-and-questions) normally. Once all runs settle, the agent summarizes each part without merging them; use [Combine](#combine-into-one-stack) when ready.

### Where a chat's run stops

Each chat split line stops after the stage chosen in **Stops after**. It starts at the workflow's **A run hands back after** stage in its [split lane](/docs/settings/settings/#the-split-lane), which is Validate in Default, Check in Quick fix and Research in Research only. Visor never auto-selects a PR-creating stage. Picking a stage that opens a pull request, like Publish, marks the line **Opens a pull request** and lets that run open its own PR.

Changing project, workflow, or instance resets **Stops after** to the workflow default. Plain-chat and remote-instance lines have no stop selector; projectless lines run only stage one.

### Carry on

To push a handed-back local chat run further, choose **Carry on** from the Runs panel menu or under its report. Pick a later stage in **Carry on to**, which starts at the last stage, and confirm. The run continues in the same conversation, worktree, and branch. Carrying on to a publishing stage lets it open a PR.

You can also ask in words, such as "take the API part through Review", so the agent calls `run` with `continue`, once you have sent a message since the runs started. Remote runs, plain chats, active runs, and runs already at their last stage cannot carry on.

### Combine into one stack

When two or more chat runs in the same project have handed back with branches, **Combine into one stack** appears in the Runs panel. Its dialog lists the branches in the order they stack, all ticked. Untick any you want to leave out, keep at least two, pick a **Stops after** stage, then press **Combine**.

Visor launches a new run that stacks those branches in order with `gh stack` on a fresh branch, then continues to the chosen stop stage. Only runs in the same project can combine.

## The split lane

A split ticket or local task follows its workflow's split lane. For write workflows like Default:

| Stage   | The agent                                                                                                |
| ------- | -------------------------------------------------------------------------------------------------------- |
| Split   | Plans the parts and calls `run` with `start`. Ends when you press Start. Read-only.                      |
| Run     | Tracks runs, relays questions, and reports once every run settles. Read-only.                            |
| Combine | Creates a fresh branch, stacks run branches with `gh stack`, resolves conflicts, and summarizes changes. |

For read-only workflows like Research only, the lane is Split, Run, and Report, synthesizing findings without editing files. After the lane finishes, the orchestrator continues through the remaining workflow stages, such as Validate, Review, Publish, and Babysit in Default.

## Combine and go back

When Run ends, Visor reports every run's final state to the agent:

- Handed-back runs in the same project supply their branches.
- Runs in other projects stay in their own repositories and are noted, not combined.
- Stopped or failed runs are skipped and noted.
- Moved runs supply their replacement run.

The agent always combines onto a new branch like `PROJ-123-combined`, never onto a run's branch. Later stages like Review in Default can return to Run to request fixes by calling `run` with `message`, after which Combine re-runs on the same branch and worktree.

## Work with no repository

Projectless chats default to Research only, running one read-only stage per run, though individual lines can still specify a project. Lines with no project can only use read-only workflows. A ticket or local task without a repository can split only if every stage in its split lane is read-only.

## Runs on other instances

On [linked](/docs/settings/instances/#link-instances) instances, each split line has an **Instance** picker, defaulting to **This instance**. Visor checks remote instances for a project matching the line's Git origin remote:

| Answer                      | Means                                                                                          |
| --------------------------- | ---------------------------------------------------------------------------------------------- |
| Has the repository          | A project there matches the origin remote.                                                     |
| Will clone it               | No checkout exists, but the instance has a [Clone directory](#the-clone-directory) configured. |
| Doesn't have the repository | No checkout and no clone directory; unselectable.                                              |
| Doesn't answer              | Unreachable, or it doesn't recognize this instance; unselectable.                              |
| Needs an origin remote      | The line's project has no origin remote to match; unselectable.                                |
| Can't tell                  | It runs an older version of Visor. You can still pick it.                                      |

**Start** stays disabled while any remote line is checking, unreachable, or missing the repository without a clone directory. Visor rechecks every 15 seconds and re-enables Start automatically once resolved.

Remote runs use the target instance's workflow for that project, matching a line's workflow only if the same workflow ID exists there, even if Orchestrator is off on the remote instance. The target must support the selected model.

The other instance or VM says when a run asks something or hands back, and its report or question comes back right away under that instance's name. If that message gets lost, Visor looks at the run itself within 2 minutes. Runs that need to clone first or pull a branch show a status note while preparing.

### Runs in VMs

The **Instance** picker also lists the [VMs](/docs/using/vms/) on this computer, and those on linked instances as `shop VM on Studio`. It lists the ones here even when nothing is linked. A run in a VM works like one on another instance, with a few differences:

- A VM holds one project, so it takes only parts for that project's repository. It never clones another one.
- It can use any of your models except Antigravity's, which [aren't available in VMs yet](/docs/using/vms/#models-in-a-vm). A part without a model of its own uses this conversation's model, or the VM's default if that's Antigravity's.
- Starting a run or sending it a message starts a stopped VM. Checking on a run doesn't, so nothing new comes back from a stopped VM until something starts it. Stopping or removing the run starts it too. If the VM can't be reached then, Visor stops or removes the run once the VM is up again.
- If the VM can't start, Visor keeps trying for about 10 minutes, then the run fails with the reason. A message that couldn't go in is reported once, and the run stays as it was. If the VM was deleted, the run says so.
- The VM isn't told which instance asked, or anything about your other instances.

A VM on a linked instance is reached through that instance, so both need this version of Visor.

A chat in a VM can start runs and commands on this computer, linked instances and other VMs only if you [let VMs use your instances](/docs/settings/instances/#let-vms-use-your-instances). They work only on repositories the VM has. A run can't be moved from the web or the apps there.

### The branch comes home

When a remote run hands back with commits, the remote instance sends a Git bundle. Visor validates the bundle and imports only that branch as a new local branch, never overwriting an existing or default branch. Its name ends with the instance's, like `PROJ-123-api-studio` for `PROJ-123-api` from Studio. If a run hands back again, the next one is `PROJ-123-api-studio-2`.

The run stays marked working until the branch arrives. Visor retries unreachable instances; bundles over 512 MiB, from mismatched repositories, or failing Git validation fail the run.

### Move a run

Choose **Move to another instance** from a working or waiting run's menu, pick the destination instance, and click **Move**.

Visor tells the run to stop, commit all changes, and summarize progress. Once that turn ends, a new run starts on the target instance with the brief, handoff summary, and branch, and the old run shows as moved. Moves between two remote instances route through this instance. If the target does not answer for 10 minutes, the move ends and the old run stays as it was. If the target refuses the new run or can't start it, Visor stops the old run on its branch, and you can write to it to carry on.

Moves are refused if the run is not working or waiting, already runs on that instance, or is already moving. If its worktree still has uncommitted changes after that turn, the run stays where it is, because uncommitted changes and transcript history do not travel. Moves are also refused if the target is unreachable, outdated, or lacks the repository and a clone directory. Agents can also call `run` with `move` once you have written since the split started.

### Run a command on another instance

An agent can run a shell command on another linked instance, or in a VM that has the conversation's repository, without starting a run, such as a long test suite on a faster machine. It calls `run` with `exec`, the `instance`, the `command`, and optional `minutes`, 30 by default and at most 120. It needs no approval from you, and the turn carries on while the command runs.

Visor commits the conversation's work as it stands to a ref of its own, without touching your branch, index or files. That includes staged, unstaged and untracked files, but not ignored ones. The other instance fetches that commit as a Git bundle and checks it out in a temporary worktree of its own checkout. If it has no checkout of the repository, it clones one into the clone directory first. Then it runs the command there. The exit code, or a note that it ran out of time, and the last 6,000 characters of output come back as a report under the instance's name. The temporary worktree and ref are removed afterward.

Commands follow the same rules as the agent's own shell commands, so read-only stages and the push and Jira rules still apply. Sandboxed chats and memory reviews cannot run them. If the other instance restarts while the command runs, the command stops and the report says so. Pressing Stop on the conversation stops the command on the other instance too, and no report comes back.

### The clone directory

Set **Clone directory** in **Settings, Projects** to allow remote runs to clone missing repositories onto this instance. It is empty by default so missing repositories are refused, stays local to each instance, and must follow the [project rules](/docs/using/projects-and-worktrees/#add-a-project).

Visor clones into a subdirectory named for the repository, appending `-2` on collisions, and registers it as a project. GitHub repos clone via `gh`; other hosts clone over HTTPS using existing Git credentials, rejecting numeric IP hosts and malformed remotes. Failed clones clean up their directory. Stopping a run mid-clone keeps the cloned project and skips starting the run.

## When the orchestrator goes away

Choosing **Continue as chat** on staged work, or deleting an orchestrator while keeping its runs, releases every run to stand alone. Active runs stop, and all released runs enter Needs you and notify normally; unreachable remote instances cannot be released.

Removing a chat or Jira ticket that has runs prompts **Remove its N runs too**, checked by default only when all runs have finished. When checked, it deletes runs locally and on reachable remote instances while leaving worktrees and branches on disk. Removing several rows at once takes each orchestrator's runs only when all of them have finished; otherwise its runs stay as conversations of their own. **Delete local task** doesn't ask about runs and always keeps them as conversations of their own.

Turning Orchestrator off leaves in-progress splits intact. Active splits finish Run and Combine, pending splits can still start, and the agent can still message, stop, and move existing runs, but cannot propose new staged splits.

## Limits

- Splits are two levels deep, consisting of the orchestrator and its runs. Runs cannot split further.
- Runs in other projects cannot be combined into the orchestrator's stack; their branches stay in their own projects.
- Each split proposal holds at most 12 lines.
