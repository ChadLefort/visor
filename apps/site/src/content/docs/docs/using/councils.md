---
title: Councils
description: Run one request through several workers at once, then have reviewers weigh what they returned.
---

A council runs one request across multiple independent workers in parallel, then has reviewers inspect every worker's output and deliver a single report to the conversation.

Council files define the worker and reviewer lineup, models, and copy counts. Visor reads both its own council files and Pi prompts that contain a `bestOfN` front matter block.

## How a council runs

- All workers start at once, each starting fresh with a short digest of the conversation and the task.
- Once every worker finishes or fails, reviewers start. They read all worker answers, plus diffs in write councils, verify claims against the code instead of voting by majority, and avoid picking an automatic winner.
- Reviewers' answers arrive as one council report. A conversation runs one council at a time.

Councils are read-only by default. In a [council that makes changes](#councils-that-make-changes), each worker edits its own worktree, reviewers remain read-only, and you choose what applies to your branch. Council members cannot delegate to subagents or start chats.

## Council files

### Where Visor finds them

Councils are Markdown files read from four directories:

| Directory                                                                  | Used by                       |
| -------------------------------------------------------------------------- | ----------------------------- |
| `councils` in the profile directory, `~/.config/visor/councils` by default | Every conversation            |
| `prompts` in Pi's agent directory, `~/.pi/agent/prompts` by default        | Every conversation            |
| `.visor/councils` in a project                                             | Conversations in that project |
| `.pi/prompts` in a project                                                 | Conversations in that project |

Only files with a `bestOfN` front matter key load as councils. On name collisions, project overrides global, and Visor overrides Pi, so `.visor/councils` wins over `.pi/prompts` and profile `councils` wins over Pi `prompts`. Worktrees fall back to their source project if they have no councils; projectless chats see global councils only. Chats [in a VM](/docs/using/vms/) get your global councils and the project's own. [Antigravity isn't available there yet](/docs/using/vms/#councils-and-subagents-on-antigravity), so its members are swapped or left out, and the card and the report say which.

Visor scans subdirectories up to four levels deep, so `co/co-review.md` loads as `co-review`, follows symlinks, and reloads on every list without a restart. Edit councils in **Settings, Instructions and subagents** or any text editor. See [councils in Settings](/docs/settings/settings/#councils).

### Names

The filename defines the council name, so `co-review.md` runs as `@council:co-review`. Names start with a letter or digit, allow letters, digits, dots, dashes, and underscores, max out at 80 characters, and match case-insensitively.

### Write a council

Default starter template in Settings:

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

The Markdown body is the shared worker task. Every `$@` is replaced with your request; if omitted, the request appends to the end. `description` appears in the `@` menu and Settings, and unrelated keys like Pi's `argument-hint` are ignored.

### The `bestOfN` block

| Property          | Value             | What it sets                                                                                          |
| ----------------- | ----------------- | ----------------------------------------------------------------------------------------------------- |
| `workers`         | List of slots     | Workers taking the request; defaults to one general helper                                            |
| `reviewers`       | List of slots     | Reviewers checking worker output; defaults to one reviewer                                            |
| `worktree`        | `true` or `false` | `true` enables a [council that makes changes](#councils-that-make-changes); otherwise read-only       |
| `finalApplier`    | One slot          | With `worktree: true`, the Apply agent carrying out the reviewers' plan; defaults to a general helper |
| `reviewerContext` | `compact`         | Gives reviewers an up-to-8,000-character digest of the conversation; workers always get it            |

A reviewer slot without an `agent` uses your `Reviewer` subagent if defined, otherwise a general helper. Without a `task`, a reviewer in a read-only council checks the workers' answers against the code and writes the report you read. In a council that makes changes, it compares the workers' versions.

### Slots

Each worker, reviewer, and Apply agent entry supports:

| Property               | Value                                                     | What it sets                                                                                          |
| ---------------------- | --------------------------------------------------------- | ----------------------------------------------------------------------------------------------------- |
| `agent` or `subagent`  | [Subagent definition](/docs/using/subagents/) name        | Agent running the slot; defaults to a general helper                                                  |
| `model`                | `provider/model-id` or `provider/model-id:level`          | Model override; falls back to definition model, then conversation model                               |
| `thinking` or `effort` | `off`, `minimal`, `low`, `medium`, `high`, `xhigh`, `max` | Thinking level when `model` omits one; read only alongside `model`, with `thinking` taking precedence |
| `count`                | Integer >= 1                                              | Number of parallel copies; defaults to 1                                                              |
| `taskSuffix`           | Text                                                      | Appended to the shared task for this slot; shown as **Focus** on the card                             |
| `task`                 | Text                                                      | Replaces the shared task for this slot; supports `$@`                                                 |

Unrecognized properties like Pi's `cwd` are ignored.

### Limits

- Up to 8 workers and 4 reviewers per council, including `count` copies.
- Up to 8,000 characters for request, `task`, or `taskSuffix`.
- Up to 64 KB per file saved in Settings.
- Up to 100 councils per directory and 2,000 scanned filesystem entries; the list in Settings, in the web and Mac apps, warns when a directory goes over.

### When a council has a mistake

Invalid councils still appear in Settings and the `@` menu with their error, disabled from starting, without blocking other councils. Validation catches invalid YAML, invalid filenames, wrong `bestOfN` types like `count: 0`, `model` without a provider, invalid `thinking` or `effort` levels, worker or reviewer count overflows, and `finalApplier` without `worktree: true`.

## Start a council

Mention `@council:<name>` anywhere in your message, or pick under **Councils** in the `@` menu. The remaining text becomes the request:

```text
@council:co-review the uncommitted changes to the auth flow
```

If multiple councils are mentioned, the first counts. Either way, Visor shows a confirmation card above the composer and ends the turn. In the Mac app, press **Review** on the bar that says **A council is ready to start** to open the card. On the iPhone, the card is at the end of the conversation. Nothing starts until you click **Start**, which says how many workers, like **Start 2 workers**. Empty requests prompt you for what to work on, and active councils block starting another until finished.

You can also ask in plain words. Ask to run or retry a council, like "run the co-review council", and the conversation's agent starts it with the `council` tool's `start`, with the same checks as **Start**. Ask for a few independent opinions without naming a council, and the agent looks through yours for one that fits. Name a council to look at first, and it shows the card with `propose`. Subagents have neither. Councils from a project's own `.visor/councils` or `.pi/prompts` always go through the card.

The agent starts a council only after you write, once per message: a council that starts needs your word again before the agent starts another. A message the agent passes to a chat on [another instance](/docs/settings/instances/) or to one of its [runs](/docs/using/orchestration/) counts once there too. In a [cron's chat](/docs/using/bot/), the prompt you wrote for the cron counts, so a cron can run a council while you're away. A prompt that an agent wrote without you asking doesn't.

### The card

Before pressing **Start**, you can edit **Request** and add, remove or configure **Workers** and **Reviewers**. Each one has an agent, model, copy count and **Focus**. You can also set **Apply** for write councils, and toggle **Give reviewers a short digest of this conversation**. Edits save for this run without changing the council file. On the iPhone, you can only start or dismiss the council, so change the card in the Mac or web app.

**Start** disables when the request is empty or any slot names a missing subagent or unavailable model. Start also refuses if the proposal changed since you viewed it, another council is still running, or a write council lacks a prepared worktree or a write-capable stage. Click **Dismiss** to cancel.

## While it runs

A panel headed **Council:** and the council's name tracks **Workers**, **Reviewers**, and **Apply** separately from other subagents. The web app shows it above the composer. The Mac app has it in **Details** and in the checklist that opens from the conversation's title, and the iPhone app in the checklist. Each row shows state (Working, Done, Failed, Waiting, or Stopped), model, diff stats for write councils, turns, tool calls, output tokens, and duration. Select any started member to view its transcript.

Stop a council from the panel menu's **Stop council**, which cleans up worker worktrees immediately, except any [Visor couldn't read](#cleanup). The Mac and iPhone apps ask you to confirm. The conversation's Stop button also stops a council that is still working, but not one that waits for you to pick what to apply. You can also ask the conversation's agent how the council is going or to stop it, or only one member like Worker 2; it uses the `council` tool's `status` and `stop`. A stopped member counts as failed for the reviewers. Individual failed workers are excluded and reported to reviewers; if every worker or every reviewer fails, the council fails. When only the reviewers of a read-only council fail, the agent still gets the workers' answers, marked as unchecked.

## Review results

Reports appear with a **Council report** badge, using tabs when multiple reviewers run. Findings formatted as Markdown checklist items with bold severity, like ``- [ ] **Critical** `src/auth.ts:42` The token check runs after the redirect. (Source: Worker 1)``, render as selectable rows in the web and Mac apps, with Critical and Important items highlighted. The iPhone app shows the report as text, without the rows or **Fix N findings**.

Click **Fix N findings** to draft a message in the composer listing the checked findings without auto-sending. In chats and Manual mode, the agent waits for your instructions; in Auto mode, staged work fixes verified findings within stage rules.

## Councils that make changes

Councils with `worktree: true` require a [prepared worktree](/docs/using/projects-and-worktrees/) and, in staged work, a write-capable stage. They can't run for work in a [VM](/docs/using/vms/), because the workers would install packages and run commands on your computer instead: **Start** says so, and a stage that names one does its work itself.

### The workers' worktrees

Visor creates one detached worktree per worker named `<worktree>-council-<6-char-id>-<n>`, like `PROJ-123-auth-council-3f9a2c-1`. Each starts from the current commit with uncommitted changes, untracked non-ignored files, and worktree setup files like `.env`. Dependencies install from the detected lockfile using `bun install --frozen-lockfile`, `pnpm install --frozen-lockfile`, `yarn install --frozen-lockfile`, or `npm ci`. If one worker's setup or install fails, the others still run.

Workers edit only their own worktree and temp directory under the conversation's command guard, leaving changes uncommitted. Once finished, Visor saves each diff and passes it to the reviewers.

### Compare and apply

Write-council reports show each worker's model and diff stats, side by side in the web app, with the reviewers' analyses. Under **Apply to** and your branch's name, pick what lands there:

- **The reviewers' plan.** Runs the Apply agent, or a general helper if none is set, in your worktree to apply or merge worker changes and verify them.
- **One worker as it is.** Applies the diff of one worker that you pick.
- **None of them.** Discards all worker changes. Say "drop these and run it again" and the agent does both.

Pick and click **Apply**, or tell the agent in words, like "apply worker 2", and it calls the `council` tool's `apply`. Only a message you write after the council finished counts as your pick, so what you said while it worked doesn't, and neither does a cron's prompt. Staged work in Auto mode with a configured `finalApplier` applies the reviewers' plan without waiting.

Applied changes land uncommitted on your branch. If a patch fails to apply cleanly or the Apply agent stops or fails, the error appears under the report, the agent says why in the conversation, and you can pick again.

### Cleanup

Worker worktrees and saved diffs are deleted once changes land, when the council fails or stops, when the conversation is removed, or on next load after a crash. If Visor can't read a worker's changes, that worker counts as failed, and its worktree stays, named in its error, even after you stop the council, until you remove the conversation. Your conversation's worktree stays untouched.

## A council on a workflow stage

Attach a council to a stage under **Settings, Workflow stages**. See [stages](/docs/settings/settings/#stages). When work enters that stage, Visor stages the council card automatically. Manual mode waits for Start; Auto mode starts immediately unless a slot is invalid. If the council makes changes and the work has no worktree yet, the agent prepares one first and the card follows.

The agent does the stage itself if you dismiss the card, or if the council is missing or invalid. It also does so when a council that makes changes is on a read-only stage, or on work that can't have a worktree.

## How a council holds the stage

An agent cannot report or roll back a stage while a stage council card awaits action, a council is running, awaiting apply, or applying, or a council report is unread. The agent ends its turn until the report or apply result arrives. Cards you mention or the agent proposes do not hold the stage until started.

See also [subagents](/docs/using/subagents/) and [mentions](/docs/using/conversations/#mention-instances-models-subagents-and-files).
