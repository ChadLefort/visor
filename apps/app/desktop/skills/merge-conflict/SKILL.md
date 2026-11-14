---
name: merge-conflict
description: >-
  Resolve every conflict in an existing Git rebase and continue replaying
  commits until the rebase finishes. Use when explicitly invoked to finish a
  rebase already in progress or when the PR babysitting workflow starts one.
compatibility: Requires Git and an existing rebase. Standalone use also requires Jira CLI access.
---

# Finish a rebase

Finish the rebase that is already in progress. Resolve conflicts and run
`git rebase --continue` until Git reports that the rebase is complete.

A project or team may keep an add-on skill with its own rules for this one. When the workflow or the owner names one, read it too and follow its rules on top of these.

## Rules

- Do not start a new rebase.
- Do not ask for confirmation after each conflict. Inspect the code and commit intent, make the best safe resolution, and continue.
- Do not abort the rebase, reset the branch, switch branches, push, force-push, or create separate commits.
- Do not skip a non-empty commit or discard either side just to remove conflict markers.
- Do not modify unrelated files.
- Treat Jira as read-only. Do not edit, transition, assign, or comment on the issue.
- During a rebase, `ours` is the target branch plus commits already replayed. `theirs` is the commit currently being replayed. Do not choose a side from those labels alone.
- Preserve the target branch's current architecture while carrying forward the replayed commit's intended behavior. Combine independent changes when both are needed.
- Stop only when the repository is no longer rebasing, Git metadata is damaged, required files or tools are unavailable, or a safe resolution cannot be inferred after inspecting the surrounding code, history, and tests.

## Workflow

### 1. Confirm the rebase state

Run:

```bash
git status
git diff --name-only --diff-filter=U
```

If Git does not report a rebase in progress, stop and tell the user. Do not start one.

### 2. Load the change context

When running standalone, resolve the issue key before editing conflicts:

1. Use a key from `$ARGUMENTS` when one is provided.
2. Otherwise, extract the first `[A-Z]+-[0-9]+` key from the branch named by `git status`.
3. If the rebasing branch is unclear, run these commands and read whichever `head-name` file exists:

   ```bash
   git rev-parse --git-path rebase-merge/head-name
   git rev-parse --git-path rebase-apply/head-name
   ```

When this workflow was entered from `pr-babysit`, reuse the PR and ticket context already collected there. An issue key is optional when that context makes the intended behavior clear.

For standalone use, if you cannot find an issue key, ask the user for it before resolving conflicts. Read the issue without changing it:

```bash
jira issue view "$ISSUE_KEY" --comments 5
```

Read the summary, description, acceptance criteria, recent comments, and linked context. Use the ticket's intended user behavior to guide every resolution. In standalone use, if Jira is unavailable because the CLI is missing, unauthenticated, or offline, report the blocker before changing conflicted files.

### 3. Understand the replayed commit

Use these commands as needed:

```bash
git show --stat --oneline REBASE_HEAD
git show REBASE_HEAD -- <path>
git diff --cc -- <path>
git ls-files -u -- <path>
git show :1:<path>
git show :2:<path>
git show :3:<path>
```

Read each conflicted file and enough related code, tests, and history to understand the target branch's current design, the replayed commit's goal, and the Jira ticket's expected behavior.

### 4. Resolve every current conflict

For each path from `git diff --name-only --diff-filter=U`:

1. Resolve the conflict from the Jira intent and code behavior, not only marker position.
2. Adapt the replayed change to upstream API or structural changes instead of restoring outdated code.
3. Remove every conflict marker.
4. Stage the resolved path with `git add -- <path>`, or use `git rm -- <path>` when deletion is correct.

Handle modify/delete, rename, add/add, and file mode conflicts deliberately. Do not use bulk `--ours` or `--theirs` resolution.

Verify that no conflicts remain:

```bash
git diff --name-only --diff-filter=U
git diff --check
```

Do not continue while unmerged paths or conflict markers remain.

### 5. Continue without an editor

Run:

```bash
GIT_EDITOR=true git rebase --continue
```

Then inspect `git status` again.

- If Git stops on another conflict, return to step 3.
- If Git reports an empty replayed commit and the working tree and index contain no intended changes, run `git rebase --skip`, then continue the loop.
- If a hook or focused check fails because of the resolution, fix the resolution, stage it, and retry `git rebase --continue`.
- Do not run broad test suites after every replayed commit unless they are needed to determine a resolution.

### 6. Finish

Repeat until `git status` no longer reports a rebase in progress. Then run:

```bash
git status --short --branch
```

Report that the rebase completed, summarize the resolved conflicts, and mention any validation run. Do not push the rebased branch.
