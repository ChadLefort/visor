---
title: Councils
description: Run one request through several workers at once, then have reviewers weigh what they returned.
---

A council runs one request through several workers at the same time. Each worker takes the request on its own and never sees the others' work. Once every worker has finished, reviewers read what each one returned and weigh it. Their answer comes back to the conversation as one report.

A council's file sets its lineup, who works and who reviews, on which models, with how many copies of each. Visor reads its own council files and Pi's prompts that have a `bestOfN` block, so a council written for Pi runs in Visor as it is.

## How a council runs

- Every worker starts at once. Each one starts fresh with a short digest of this conversation, then the task.
- Once every worker has finished or failed, the reviewers start. They read every worker's answer, and in a council that makes changes, what each one changed. Visor tells them to treat the workers' answers as claims, to check them against the code rather than go by a majority, and not to pick a winner.
- The reviewers' answers arrive in the conversation as the council's report.
- A conversation runs one council at a time.

A council only reads unless its file says it makes changes. Its workers and reviewers run nothing that changes files or Git state, whatever the stage allows. In a [council that makes changes](#councils-that-make-changes), each worker edits a worktree of its own, the reviewers still only read, and you pick what lands on your branch. No member can delegate to a subagent or start a chat.

## Council files

### Where Visor finds them

A council is a Markdown file. Visor reads four folders:

| Folder                                                                  | Used by                       |
| ----------------------------------------------------------------------- | ----------------------------- |
| `councils` in the profile folder, `~/.config/visor/councils` by default | Every conversation            |
| `prompts` in Pi's agent folder, `~/.pi/agent/prompts` by default        | Every conversation            |
| `.visor/councils` in a project                                          | Conversations in that project |
| `.pi/prompts` in a project                                              | Conversations in that project |

Only a file whose front matter has a `bestOfN` key is a council. Visor passes over every other prompt in Pi's folders.

When two folders hold a council of the same name, one wins:

- A project's council replaces a global one.
- At the same level, Visor's folder replaces Pi's. `.visor/councils` wins over `.pi/prompts`, and the profile's `councils` wins over Pi's `prompts`.

A worktree uses its own `.visor/councils` and `.pi/prompts`, or its source project's when it has no councils of its own. A chat without a project gets only the global councils.

Visor looks in subfolders too, up to four folders deep, so a Pi prompt at `co/co-review.md` is the `co-review` council. Folders and files can be symbolic links. Visor reads the folders each time it lists councils, so a new or changed file applies without a restart.

You can add, edit, rename and delete councils in Settings, Instructions and subagents, or in any editor. See [councils in Settings](/docs/settings/settings/#councils).

### Names

The file name is the council's name, so `co-review.md` is the `co-review` council and you start it with `@council:co-review`. Use letters, digits, dots, dashes and underscores, starting with a letter or digit, up to 80 characters. Visor matches a name without regard to case.

### Write a council

This is the council **New** starts from in Settings:

```markdown
---
description: Two independent reviews of the changes, checked by a third.
bestOfN:
  worktree: false
  reviewerContext: compact
  workers:
    - agent: Reviewer
      count: 2
  reviewers:
    - agent: Reviewer
---

Review the changes for this request: $@
```

Everything after the front matter is the shared task every worker gets. Visor puts your request where the task says `$@`, everywhere it says it. A task without `$@` gets the request after it.

`description` is what the `@` menu and Settings show. Visor ignores other properties outside `bestOfN`, like Pi's `argument-hint`.

### The `bestOfN` block

| Property          | Value             | What it sets                                                                                                                                        |
| ----------------- | ----------------- | --------------------------------------------------------------------------------------------------------------------------------------------------- |
| `workers`         | A list of slots   | Who takes the request. Without it, one general helper                                                                                               |
| `reviewers`       | A list of slots   | Who weighs what the workers returned. Without it, one reviewer                                                                                      |
| `worktree`        | `true` or `false` | `true` makes a [council that makes changes](#councils-that-make-changes). Without it, or with `false`, the council only reads                       |
| `finalApplier`    | One slot          | Only with `worktree: true`: the Apply agent, which carries out the reviewers' plan. Without it, a general helper does                               |
| `reviewerContext` | `compact`         | Gives the reviewers a short digest of this conversation, up to 8,000 characters. Any other value gives them none. Workers get the digest either way |

A reviewer slot that names no agent runs as your subagent named Reviewer when you have one, and as a general helper when you don't.

### Slots

Each worker, reviewer and Apply agent is a slot:

| Property               | Value                                                               | What it sets                                                                                                           |
| ---------------------- | ------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------- |
| `agent` or `subagent`  | A [subagent definition](/docs/using/subagents/)'s name              | Who runs the slot. Without one, a general helper                                                                       |
| `model`                | `provider/model-id`, or with a level, like `provider/model-id:high` | The model it runs on. Without one, the definition's model, then the conversation's                                     |
| `thinking` or `effort` | `off`, `minimal`, `low`, `medium`, `high`, `xhigh` or `max`         | The thinking level, when `model` names none. Visor reads them only beside a `model`, and `thinking` wins over `effort` |
| `count`                | A whole number from 1                                               | How many copies run the slot, each on its own. Without it, 1                                                           |
| `taskSuffix`           | Text                                                                | Added after the shared task for this slot only. The card shows it as **Focus**                                         |
| `task`                 | Text                                                                | Replaces the shared task for this slot. `$@` works here too                                                            |

Visor ignores `cwd`, which is Pi's own, and any other property in a slot.

### Limits

- Up to 8 workers and 4 reviewers in one council, counting copies.
- A request, a `task` or a `taskSuffix` holds up to 8,000 characters.
- Settings saves a file up to 64 KB.
- Visor reads up to 100 councils in a folder, and looks at up to 2,000 files and folders. Past either, the list says councils were left out.

### When a council has a mistake

A council with a mistake still shows in the `@` menu and Settings, with what's wrong, but it can't start. Every other council still loads.

These count as mistakes:

- Front matter with a `bestOfN` key that isn't valid YAML
- A file name with characters other than letters, digits, dots, dashes and underscores
- A `bestOfN` value of the wrong kind, like `count: 0`
- A `model` without a provider, like `claude-opus-5-5`
- A `thinking` or `effort` beside a `model` that isn't a level in the table
- More than 8 workers or 4 reviewers, counting copies
- A `finalApplier` without `worktree: true`

## Start a council

Type `@council:` and the name, or pick it under **Councils** in the `@` menu. Typing `@council:` lists only councils. The rest of the message is the request:

```text
@council:co-review the uncommitted changes to the auth flow
```

The mention can go anywhere in the message, and the request is the message without it. When a message names several councils, the first one counts. A new chat's first message can name one too. A council with a mistake shows in the menu with its problem, and you can't pick it.

Naming a council starts nothing. Visor puts its card above the composer, and the agent ends its turn. When the message says nothing besides the mention, the agent asks what the council should work on. When another council of the conversation is still working, the agent says so, and you can name it again once that one finishes.

You can also ask in plain words, like "run the co-review council on the auth changes". The agent puts up the same card with `propose_council`. Only the conversation's own agent can, not a subagent.

### The card

The card's heading reads like "Council: co-review", with **Review only** or **Makes changes** and the file's path beside it. Everything on it is yours to change before Start:

- **Request**, what the workers take on.
- **Workers** and **Reviewers**, a row for each slot, like "Worker 1". Each row has the agent, **General helper** or one of your subagents, the model, which starts as **Default model**, and how many copies run it. The remove button takes a row out, down to one in each. **Add a worker** and **Add a reviewer** add a general helper, up to the limits.
- **Focus**, folded under each row, says what that slot pays most attention to.
- **Apply**, in a council that makes changes, sets the agent and model that carry out the reviewers' plan. When the file names none, **Add an Apply agent** adds one.
- **Give reviewers a short digest of this conversation**, ticked when the file says `reviewerContext: compact`.

Visor saves your changes as you make them. The card's changes don't change the file.

**Start** counts the workers, like **Start 3 workers**. **Dismiss** takes the card away. Start stays off while the request is empty, which the card points out with "Say what the council works on.", or while a row can't run. A row that can't run says why under it, like "Tester isn't one of your subagents." or "This instance can't use anthropic/claude-opus-5-5."

Start refuses before anything runs in these cases:

| Message                                                                           | When                                                      |
| --------------------------------------------------------------------------------- | --------------------------------------------------------- |
| The council changed since you last looked at it. Look again, then press Start.    | The agent put up a new card since you last looked.        |
| The co-review council is still working. Start this one once it finishes.          | Another council of the conversation is working.           |
| Prepare the worktree first, so the workers have something to copy.                | A council that makes changes, before the worktree exists. |
| A council that makes changes needs a stage that can change files, like Implement. | A council that makes changes, in a read-only stage.       |

## While it runs

The **Council** panel heads the conversation's progress, titled like "Council: co-review". It follows the newest council, and adds "done", "failed" or "stopped" to the title once that council ends. Its members show here, not in Agents.

The panel has a section for **Workers** and **Reviewers**, and for **Apply** in a council that makes changes. Each section counts its members, like "2 of 3 done", or says what it waits for: "wait for the workers", or for Apply, "wait for your pick". Each member's row shows:

- Its state: Working, Done, Failed, Waiting or Stopped.
- Its title, like "Worker 2", and its model.
- In a council that makes changes, what a worker changed, like "+42 -8, 3 files".
- Its turns, tool calls, output tokens and how long it took, or why it failed.

Select a member that has started to open its sheet, with its whole transcript.

The menu button at the end of the panel's title has **Stop council**, while the council works or waits for your pick. It doesn't ask first. Every member stops, and a council that makes changes removes its workers' worktrees. The conversation's own Stop stops a working council too.

A worker that fails is left out, and the reviewers hear why. When every worker fails, the council fails with "Every worker failed." and no reviewer starts. When every reviewer fails, it fails with "Every reviewer failed."

## Review results

The report arrives as a message titled like "Council: co-review", with a **Council report** badge.

Lines written as findings show as a list to tick, each ticked to start with. A finding is a list item with a severity in bold, like ``- [ ] **Critical** `src/auth.ts:42` The token check runs after the redirect. (Source: Worker 1)``. Its row shows the severity, the file and line, the text and which worker found it. Critical and Important findings stand out from the rest. Everything else in the report shows as written.

**Fix 3 findings** puts a message at the top of the composer, above any draft: "Fix these findings from the co-review council:", then each ticked finding. It doesn't send, so you can change it first. Untick a finding to leave it out.

With several reviewers, each one's answer has a tab, like **Reviewer 1** and **Reviewer 2**.

In a chat, or staged work in Manual, the agent shows the findings briefly and waits for you to say which to fix. Staged work in Auto addresses the verified findings within the stage's rules.

## Councils that make changes

A council whose file says `worktree: true` gives each worker a worktree of its own to change. It needs the conversation's worktree to copy, so it starts only once the conversation has [prepared one](/docs/using/projects-and-worktrees/). In staged work it starts only in a stage that can change files.

### The workers' worktrees

Before the workers start, Visor makes each one a worktree beside the project's other worktrees. Its name is the conversation's worktree, then `council`, the last 6 characters of the council run's id and the worker's number, like `PROJ-123-auth-council-3f9a2c-1`. Each worktree starts from the conversation's commit, with its uncommitted changes and its untracked files that Git doesn't ignore, and the setup files, like `.env`, that Visor copies into a new worktree. It isn't on a branch, and nothing in it is pushed.

Visor then installs each worktree's dependencies from its lockfile: `bun install --frozen-lockfile` for `bun.lock` or `bun.lockb`, `pnpm install --frozen-lockfile`, `yarn install --frozen-lockfile`, or `npm ci` for `package-lock.json`. A worker whose worktree or install fails, fails on its own with "Its worktree couldn't be made:" and the reason, or "Its dependencies didn't install." The others still start.

Each worker makes its change in its worktree and leaves it uncommitted. A worker's file edits stay in its own worktree and the temporary folder, so it can't change the conversation's worktree. Its commands follow the conversation's rules, like never pushing the default branch. Visor checked the stage when the council started, so a pause or a later read-only stage doesn't stop a worker partway through its change. Once it finishes, Visor saves what it changed and counts the lines and files. The reviewers read those changes beside each worker's answer.

### Compare and apply

The report shows the workers side by side, with each one's model, its changes, like "+42 -8, 3 files", and its state. The reviewers' answers follow. Their findings have no tick boxes here.

Under **Apply to** and your branch, pick what lands:

- **The reviewers' plan**. The Apply agent works in the conversation's worktree, picks one worker's changes or brings several together, and checks the result where it can. Without an Apply agent in the lineup, a general helper does it.
- **One worker as it is**, then the worker under **Worker to apply**. Only a worker that changed something can be picked.
- **None of them**.

Press **Apply**. Visor waits for your pick. Only staged work in Auto with an Apply agent in its lineup carries out the reviewers' plan without waiting. Without an Apply agent, Auto waits for your pick too.

What lands stays uncommitted on your branch for you to look over. The report then says what landed, like "The reviewers' plan landed on PROJ-123-auth, uncommitted." or "Nothing was applied.", and the agent hears it and carries on.

A pick that doesn't land says why above the choices, and you can pick again:

- "Worker 2's changes don't apply cleanly here:" and Git's reason. A worker's changes that don't apply change nothing.
- "The Apply agent didn't finish:" and the reason.
- "Applying stopped before it finished. Pick again." when the task carrying out your pick stopped without saying how it went.

### Cleanup

The workers' worktrees and their saved changes go once your pick lands, when the council fails or is stopped, and when you remove the conversation. When a council's task crashes, Visor removes its workers' worktrees the next time it shows that council. The conversation's own worktree stays.

## A council on a workflow stage

A stage can name a council with **Council** in its form in [Settings, Workflow stages](/docs/settings/settings/#stages). As work reaches that stage, Visor puts the council's card up with a request like "The Review stage of PROJ-123: Fix the login bug." In Manual, the card waits for your Start. In Auto, the council starts by itself, unless a row on the card can't run, and then the card waits for you. The agent waits for the report, then acts on it within the stage's rules.

When the stage's council can't run, no card goes up and the agent does the stage itself. That happens when the council isn't one of yours, has a mistake, or makes changes in a read-only stage or before a worktree exists. Dismissing a stage's card tells the agent to do the stage itself.

## How a council holds the stage

A stage can't be reported, or sent back to an earlier stage, while:

- its own council's card waits for you to start or dismiss it,
- a council of the conversation works, waits for your pick or applies it,
- or a council's report hasn't been read yet.

The agent ends its turn instead, and carries on once the report or the message about what landed arrives. A card from a mention or `propose_council` holds nothing until you press Start.

See also [subagents](/docs/using/subagents/) and [mentions](/docs/using/conversations/#mention-instances-models-subagents-and-files).
