---
title: Splitting work
description: Start runs from a chat, or split a ticket or local task into runs that work at the same time, steer them from one conversation and bring their work back together.
---

A conversation can hand parts of its work to separate conversations that work at the same time. Each of those is a run, and the conversation that started them is the orchestrator. You steer every run from the orchestrator. The runs report there, and their questions come to you there.

There are two ways to start runs:

- **From a chat.** Any chat can start runs when you ask, with Orchestrator on or off. The chat stays a chat. Each run stops after the stage its line says and reports back, and you can take a run further or stack several runs' branches later. See [runs from a chat](#runs-from-a-chat).
- **From a ticket or local task.** Staged work splits at its first stage and goes through its workflow's [split lane](#the-split-lane), which brings the runs' work back together as one change. This needs Orchestrator on.

## Turn on Orchestrator

Orchestrator is off by default. Turn it on with the **Orchestrator** switch in Settings, Advanced. It saves the moment you flip it. With it on, every workflow gains a [split lane](/docs/settings/settings/#the-split-lane), and tickets and local tasks can split. A chat doesn't need it.

## Ask for runs

Visor tells agents to propose runs only when you ask for them or agree to them. When the work comes apart and you haven't asked, the agent ends its turn with a suggested reply, like "Split this into 3 runs?" in a chat or "Split this into 3 conversations?" in staged work.

- A chat starts runs when you ask in plain words, like "start a run for the API part and one for the page". Its agent proposes them with `propose_split`, and the chat takes on no stages.
- A ticket or local task splits at its first stage, Research by default. Ask for the split there, and the agent reports the stage with the split. The work then goes on through the split lane instead of the stages it would have done itself. In Manual, Visor waits for your approval before the Split stage, as before any stage. Approving doesn't start any runs.

Past its first stage, staged work can't split. With Orchestrator off it can't split at all, and the agent hears "Only a chat starts runs while Orchestrator is off." A sandboxed conversation can't start runs either, because each run needs a worktree of its own. Nor can a [memory review](/docs/using/memory/), which only reads, or a chat Visor started. Staged work shows an **Orchestrator** badge in its header once it has split.

## The split card

Proposed runs show as a card above the composer. In staged work it's titled "Split into separate conversations". In a chat it's titled "Start runs from this chat" and says "This chat stays a chat. Each run stops where its line says and reports back here." Each line is one run:

- The title, in a text field.
- **Brief**, folded by default. Visor gives the run this text about its part, and the run sees nothing else of the orchestrator.
- **Project**, one of your projects. A line starts in the orchestrator's project.
- **Workflow**, one of **Project's workflow**, **Chat** for a plain chat with no stages, or a workflow of yours by name.
- In a chat, the stage the run stops after, like **Stops after Validate**. See [where a chat's run stops](#where-a-chats-run-stops).
- The model, which starts as "This conversation's model". Once you pick a model with more than one thinking level, **Thinking level** appears beside it.
- **Instance**, when this instance is linked to others. See [runs on other instances](#runs-on-other-instances).

**Add a part** asks for a title and a brief, and **Add** puts the new line at the end. A split holds up to 12 lines. The remove button beside a line's title takes it out, down to the last line. Visor saves your edits as you make them and checks them the way it checks the agent's. The card shows the first problem it finds, like "Name this part." To change the lines another way, reply to the agent.

Nothing starts until you press **Start**, which counts the lines, like **Start 3 conversations**, or **Start 3 runs** in a chat. Auto mode doesn't start them, and neither does approving a stage. If the agent proposed again since you last looked, Start refuses with "The parts changed since you last looked at them. Look again, then press Start." and the card shows the new lines.

When you press Start, Visor starts a run for each line, and the agent hears which runs started. Staged work moves from Split to Run. A chat stays as it is. A run that can't start shows as **Failed** in the Runs panel, with the reason under it.

## Runs

Each run is a separate conversation. A run in a project works in its own worktree, on its own branch. Visor tells it to name the branch after the orchestrator's key and its part, like `PROJ-123-api`, and to commit before it hands back. A chat or local task has no ticket key, so its runs' branches start with a few words of its title and four characters of its key instead, like `test-split-runs-f8ff-api`, and keep that start if you rename it. Only committed work goes back.

A staged run follows the line's workflow. Without one, it follows its project's workflow, or the orchestrator's when the line has no project. A chat's run with no project follows Research only. A staged run always runs in Auto. A run of a ticket or local task does the stages the split lane stands in for and goes on through the stage picked under **A run hands back after**. Then it hands back. In the Default workflow that's Branch, Reproduce, Implement and Validate. It never publishes. Visor tells it not to open a pull request or move a Jira ticket, and the orchestrator does that for every part together. A chat's run stops where [its line says](#where-a-chats-run-stops) instead.

A line whose workflow is **Chat** runs as a plain chat with no stages, in a new worktree of its project or in a folder when it has none. It hands back when its turn ends without a question.

A run can use subagents. It can't split its work or start chats. `start_chat` refuses it with "A chat Visor started cannot start more; ask the owner instead." It keeps the orchestrator's limits, so a ticket's rules carry over.

A run's header says "Run of" and the orchestrator's title. Select it to open the orchestrator.

## Steer the runs

### The Runs panel

The Runs panel heads the conversation's progress, titled like "Runs · 3 · 1 needs you". Each run shows its status, the title, and a line with its stage and its project when it differs from the orchestrator's. Once this instance is linked to another, the line names the instance the run is on, this one included, and that instance's badge sits before the title. A chat's run adds its workflow and where it stops. Select the title to open the run. A note under a run says why it failed or what holds it up.

| Status                                                           | Means                                                  |
| ---------------------------------------------------------------- | ------------------------------------------------------ |
| Working                                                          | The run is working.                                    |
| Asks a question, Needs your approval, Is blocked or Hit an error | The run waits on you.                                  |
| Handed back                                                      | The run finished its part.                             |
| Stopped                                                          | You or the agent stopped it. It keeps what it did.     |
| Failed                                                           | It couldn't start or couldn't go on.                   |
| Moved to Studio                                                  | It moved, and a new run on Studio carries the part on. |

Right-click a run, or use the menu button at its end, for **Open**, **Move to another instance** and **Stop**, and in a chat, **Carry on**. Move and Stop show only while the run is working or waiting, and Carry on only once a chat's run has handed back. Stop doesn't ask first. A stopped run counts as settled for the Run stage.

**Add a run** puts "Add a run: " at the start of the composer. Say what the new part is and send it. The agent proposes it, and the card's title reads "More runs for this split", with **Start 1 more**. Staged work can add runs during the Split and Run stages. Later, Start refuses with "This work is past the stages that start runs." A chat can add runs at any time, and its card keeps its title, with **Start 1 run**.

### Reports and questions

Visor watches every run. Each time a run's state changes, its last answer arrives in the orchestrator as a report, under the run's title with a **Run** badge and **Open this run**. A report that waits on you starts a turn in the orchestrator, and so does the last run to settle. Other reports join the orchestrator's context without starting a turn.

When a run asks a question or needs an approval, the orchestrator's agent brings it to you. Answer in the orchestrator, and the agent passes your answer to the run with `message_run`. Or open the run and answer it there.

A run that handed back and gets more work from the orchestrator goes back to its first stage that can change files, then hands back again. A stopped run takes no more messages from the orchestrator. Write to it in its own conversation to bring it back.

### Needs you and the sidebar

A run never shows in Needs you and sends no notifications. While a run waits, the orchestrator shows in Needs you for it. In the sidebar, runs fold under the orchestrator's row. See [runs in the sidebar](/docs/using/sidebar-and-needs-you/#runs).

## Runs from a chat

A chat that starts runs stays a chat. It has no stages and no split lane, and it needs no switch. Its runs show in the [Runs panel](#the-runs-panel), and their [reports and questions](#reports-and-questions) come to the chat as they do to staged work. Once no run is still working, the agent tells you where each part stands. It doesn't bring the parts together on its own. [Combine](#combine-into-one-stack) does that when you ask.

### Where a chat's run stops

Each line of a chat's split stops after a stage of its workflow, shown as **Stops after** and the stage. The choice starts at the stage where that workflow's runs hand back, as **A run hands back after** in its [split lane](/docs/settings/settings/#the-split-lane) says, even with Orchestrator off. In Default that's Validate, and in Research only it's Research. Visor never picks a stage that needs a pull request, so the run never publishes unless you choose it to. Choose any stage the workflow runs. A line whose stop reaches a stage that opens a pull request, like Publish in Default, says **Opens a pull request**. That run opens its own pull request for its part.

Changing a line's project, workflow or instance puts its stop back to that workflow's own. A line that's a plain chat, or runs on another instance, has no stop. A line with no project does only its workflow's first stage.

The run does its workflow's stages from the first through its stop, then hands back. The Runs panel shows its workflow and where it stops, like "Default · Implement · stops after Validate", and once it's there, like "Default · stopped after Validate".

### Carry on

A run that handed back can go further. Choose **Carry on** in its menu in the Runs panel, or **Carry on** under its report. The dialog, titled like "Carry on API part", has **Carry on to**, the stages after the one it stopped at, the last one by default. Choose **Carry on**.

The run goes on in the same conversation and worktree, on the same branch, from the stage after its stop through the one you chose, then hands back again. Carrying on to a stage that opens a pull request lets it open its own. A run that stopped after its workflow's last stage has nowhere to go, and the dialog says "It stopped after its workflow's last stage."

You can ask in words instead, like "take the API part through Review". The agent carries the run on with `carry_on_run`. It does that only once you've written since the runs started, so a run's report can't send a run on to a pull request by itself.

Only a run of this chat on this instance carries on, and only once it has handed back. A run that's a plain chat has no stage to stop after, so it can't. Visor refuses a stage that isn't later than the run's stop, naming the ones it can carry on to.

### Combine into one stack

Once two or more of a chat's runs in the same project have handed back with a branch, the Runs panel shows **Combine into one stack**. The dialog lists those runs under **Branches to stack, in this order**, each ticked, with its branch. Untick a run to leave it out. **Stops after** picks where the combined run stops on its project's workflow, that workflow's own stop by default. **Combine** needs two runs ticked.

Combine starts one more run, titled like "Combine: API part, Web part". On a branch of its own, it stacks the runs' branches in the order shown with the `gh-stack` skill, as the split lane's Combine stage does, then goes on through its workflow to where it stops. It appears in the Runs panel and reports like any other run. Only runs in the same project combine into one stack.

## The split lane

A ticket or local task that splits goes through its workflow's split lane. In a workflow that changes files, like Default, the lane has three stages:

| Stage   | The agent                                                                                                                                                                             |
| ------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Split   | Works out how the work comes apart and proposes the lines with `propose_split`. The stage ends when you press Start. Read-only.                                                       |
| Run     | Keeps track of the runs, brings their questions to you and passes your answers back. It reports the stage once no run is working or waiting. Read-only.                               |
| Combine | Prepares a branch of its own and stacks the runs' branches on it with the `gh-stack` skill, one part on top of the last. It settles conflicts between parts and says what it changed. |

In a workflow that changes no files, like Research only, the lane is Split, Run and Report. At Report the agent brings what the runs found together into one answer, and changes no files.

After the lane, the orchestrator goes on through the rest of its workflow. In Default that's Validate, Review, Publish and Babysit, so the orchestrator publishes the combined work.

## Combine and go back

When the Run stage ends, Visor gives the agent the runs as they stand:

- A run that handed back, with its branch.
- A run that worked in another project. Its branch stays in that project and can't be combined, and the agent says so in its report.
- A run that was stopped or never started. The agent leaves it out and says so.
- A run that moved. The run that took it over is the one to combine.

The agent combines on a branch of its own, like `PROJ-123-combined`, never on a run's branch.

The stages after the lane can go back to Run and Combine. In Default, Review can. Going back to Run sends work back to the runs. The agent tells each run that needs more work what to change, with `message_run`. Once every run has handed back again, Combine runs again on the same branch and worktree.

## Work with no repository

A chat with no project starts runs that follow Research only. Each run does that workflow's one read-only stage, Research, for its part. Its agent can message, carry on, stop and move its runs like any other chat's. A line can still name a project. A line with neither a project nor a repository in the orchestrator can only follow a workflow that changes no files. Otherwise the card names the line and says it "has no project, so it can only follow a workflow that changes no files."

A ticket or local task without a repository can split only when every stage of its split lane is read-only.

## Runs on other instances

When this instance is [linked](/docs/settings/instances/#link-instances) to others, each line has an **Instance** choice, **This instance** by default. Visor asks the other instances whether they have the line's repository, matched by its origin remote, and shows each one's answer:

| Answer                      | Means                                                                                                              |
| --------------------------- | ------------------------------------------------------------------------------------------------------------------ |
| Has the repository          | One of its projects has the same origin remote.                                                                    |
| Will clone it               | It has no checkout, but its owner set a [Clone folder](#the-clone-folder), so it clones first.                     |
| Doesn't have the repository | It has no checkout and can't clone one. You can't pick it.                                                         |
| Doesn't answer              | Visor couldn't reach it. You can't pick it.                                                                        |
| Can't tell                  | The instance turned the question away, as an older version does, or the line has no project with an origin remote. |

A line the agent put on another instance shows that instance's answer under it as well. While Visor asks, the card says "Checking Studio" and **Start** waits. If the instance doesn't answer, or has no checkout and can't clone one, **Start** stays off and the card says why beside the line and beside **Start**, like "Studio hasn't got github.com/acme/site and can't clone it. Add it as a project on Studio, or set a Clone folder in Studio's Settings, Projects. Or pick another instance." Pick another instance for the line, or fix it on Studio. Visor asks again every 15 seconds, so **Start** turns on by itself once the instance answers or has the repository. A line on an instance that will clone says so, like "Studio clones github.com/acme/site first, then starts the run." Pressing **Start** checks again, and starts nothing while any line can't start.

A line on another instance needs a project with an origin remote. Without one, the card says "site has no origin remote, so another instance can't find its own checkout of it."

The other instance runs the part on its own workflow for that project, and the card says so, like "Studio uses its own workflow for this project." A line's workflow counts there only if that instance has a workflow with the same id. The run does the stages that workflow gives a run, even when Orchestrator is off on that instance. It runs on the line's model, or the orchestrator's, and that instance has to be able to use it.

If the other instance stops answering after that check, before its run starts, the run notes "Studio didn't answer. Start the split again to try once more." An instance that refuses the run fails it with its own reason, like "anthropic/claude-opus-5-5 isn't signed in on this instance." An instance on a version without runs fails it with "Studio turned the run away. It may need updating to run parts of a split."

A run that has to clone its repository first, or bring a branch with it, shows a note while the other instance gets ready, like "Cloning github.com/acme/site here before the run starts."

Reports and questions come back as they do for a run here, with the instance's name after the run's title. Visor looks at a run on another instance every 30 seconds. On that instance, the run is an ordinary conversation. Its header reads like "Run of Fix the login bug", followed by MacBook's badge and short name.

### The branch comes home

When a run on another instance hands back, that instance sends its branch as a Git bundle. Visor checks the bundle with Git, takes only the run's branch from it and adds it to the orchestrator's repository as a new branch named the same way, like `PROJ-123-proj-123-api`. It never lands on a branch that exists or on the default branch. A run that committed nothing hands back with no branch.

The run counts as working until its branch is here, so the Run stage waits for it. While the other instance is slow or away, its note starts "Its branch hasn't come here yet" and Visor keeps trying. A branch that can never come fails the run with "Its branch can't come here:" and the reason. That covers a bundle over 512 MiB, one from another repository and one that fails Git's checks.

### Move a run

Choose **Move to another instance** in a run's menu, while the run is working or waiting. **Where it carries on** lists the other instances with the same answers as the line's **Instance**, and **This instance** for a run on another instance. Choose **Move**.

Visor first tells the run to stop, commit everything on its branch and say where it got to. Once that turn ends, a new run on the chosen instance takes the part on from the branch. It gets the part's brief, what the old run said and the branch. The old run shows as "Moved to Studio" once the new run has started there. While Studio gets ready, the old run's note reads "Waiting for Studio to take it. Stop the run to call the move off." If Studio gives no answer for 10 minutes, the run isn't moved. A run that moves between two other instances comes through this one on the way.

If the new run can't start, the old run shows as Stopped. Its note starts "It wasn't moved:", gives the reason and names the branch its work is on. Write to it in its own conversation to carry on.

Visor refuses a move before anything changes:

| Message                                                                                                | When                                                   |
| ------------------------------------------------------------------------------------------------------ | ------------------------------------------------------ |
| "API part" isn't working or waiting, so there's nothing to move.                                       | The run handed back, stopped, failed or already moved. |
| "API part" already runs on Studio.                                                                     | You picked the instance it runs on.                    |
| Studio didn't answer, so the run stays where it is.                                                    | Visor couldn't reach the instance.                     |
| Studio needs updating before it can take a run.                                                        | The instance is on an older version.                   |
| Studio hasn't got github.com/acme/site and can't clone it, so the run stays where it is.               | The instance has no checkout and can't clone one.      |
| "API part" is already moving to Studio. Wait for that to finish, or stop the run to call the move off. | A move of that run is under way.                       |

Uncommitted changes don't travel. A run whose worktree has them stays where it is, with the note "Its worktree has changes it didn't commit, so it wasn't moved. Ask it to commit them, then move it again." The rest of the old run's conversation and its worktree don't travel either.

The agent can move a run with `move_run`, but only once you've written since the split started.

### The clone folder

**Clone folder** in Settings, Projects is where an instance clones a repository it hasn't got, for a run another instance sends it. It's empty by default, and an empty clone folder refuses those runs. Each instance's owner sets their own, and linking doesn't share it. It must be a full path to a folder that exists and follows the [project rules](/docs/using/projects-and-worktrees/#add-a-project).

Visor clones into a folder named for the repository, like `site` in the clone folder, adding `-2` when that name is taken, and adds it as a project. A repository on github.com clones with `gh`, using its sign-in. Other hosts clone over https without prompting, so a private repository there needs credentials Git already has. A clone that fails removes the folder it made. Stopping a run while its repository clones keeps the clone as a project, and the run never starts.

| Message                                                                                                                                                                               | What happened                                                                          |
| ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------- |
| There's no checkout of github.com/acme/site here, and no clone folder is set in Settings to clone it into. Add it as a project here, or set a clone folder, then start the run again. | The instance has neither the repository nor a clone folder.                            |
| example.com isn't an address Visor clones.                                                                                                                                            | The origin remote isn't a host, an owner and a name, or its host is a numeric address. |
| Cloning failed: Git couldn't clone it.                                                                                                                                                | `gh` or `git` couldn't clone it.                                                       |

## When the orchestrator goes away

Choose **Continue as chat** on staged work, or remove the orchestrator and leave its runs, and its runs stand on their own. A run still working stops. Every run then shows in Needs you and notifies like any other work. Visor releases runs on other instances the same way, except on an instance that doesn't answer. It then clears the split.

When you remove an orchestrator that has runs, the dialog asks whether they go too, like **Remove its 2 runs too**. The box starts ticked when every run has finished, and off while any run still works or waits on you, since ticking it stops that work. Ticked, each run is removed as removing it yourself would, here and on its instance, and its files, worktree and branch stay on disk. A run on an instance that doesn't answer stays there, and Visor says so, like "Cake isn't answering, so Note from Cake stays there." An instance on an older version only releases its run. Removing several selected rows at once leaves their runs.

Turning Orchestrator off doesn't change a ticket's or local task's split that's under way, and a chat's runs don't depend on it. The orchestrator keeps its split lane, waits on its runs and goes on through Combine. A split waiting for Start can still start. The agent can't propose new lines, but it can still message, stop and move the runs it has.

## Limits

- A split has two levels, the orchestrator and its runs. A run refuses to split with "A run, or a chat Visor started, can't split its work. Say in your answer how it could come apart."
- Runs in another project aren't combined, by the split lane or by **Combine into one stack**. Their branches stay in their own projects.
- One proposal holds up to 12 lines.
