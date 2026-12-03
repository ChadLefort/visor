---
name: merge-conflict
description: >-
  Rebase the current branch onto its target, or finish a rebase already in
  progress, resolving every conflict until the rebase completes. Use when asked
  to rebase a branch, finish a paused rebase, or when the pr-babysit skill's
  rebase stops on conflicts.
compatibility: Requires Git. Reads a linked Jira ticket or GitHub issue when the task has one.
---

# Rebase and resolve conflicts

Rebase the branch, or finish the rebase in progress, and keep the intent of both sides in every resolution.

A project or team may keep an add-on skill with its own rules for this one. When the workflow or the owner names one, read it too and follow its rules on top of these.

## The loop

First [start or confirm the rebase](#start-or-confirm-the-rebase) and [learn what the branch is for](#learn-what-the-branch-is-for). Then repeat these steps.

1. List the conflicted files with `git diff --name-only --diff-filter=U`.
2. [Resolve each file](#resolve-each-file) from what both sides meant to do.
3. [Check the result](#check-the-result) for leftover markers and run a focused check.
4. [Continue](#continue) with `GIT_EDITOR=true git rebase --continue`.
5. Run `git status`. While it reports a rebase in progress, go back to step 1.

When the rebase is done, [finish](#finish).

Do not ask for confirmation after each conflict. Inspect the code and the commit's intent, make the best safe resolution and continue. Stop only for a reason in [when to stop](#when-to-stop).

## Rules

- Start a rebase only when asked to rebase, and only of the current branch.
- Do not abort the rebase, reset the branch, switch branches, push or force-push.
- Do not make commits of your own. `git rebase --continue` commits each resolution.
- Do not skip a commit that still has changes.
- Do not discard either side just to get rid of conflict markers.
- Do not resolve files in bulk with `--ours` or `--theirs`.
- Do not change files unrelated to the conflicts.
- Treat any linked ticket or issue as read-only. Do not edit, transition, assign or comment on it.
- Run a single command, such as `git status`, as a direct shell call. Put a chain of dependent commands, or the same reads over every conflicted file, in one code mode script.

## Start or confirm the rebase

Run `git status`. If it reports a rebase in progress, carry on with that one.

Otherwise, start one when you were asked to rebase.

1. Check the working tree is clean. `git status --porcelain` prints nothing when it is. If it isn't, stop and tell the user. Don't stash or discard their changes.
2. Pick the target. Use the branch the user names, else the PR's base from `gh pr view --json baseRefName --jq .baseRefName`, else the default branch, which `git symbolic-ref --short refs/remotes/origin/HEAD` prints with an `origin/` prefix to drop.
3. Fetch it with `git fetch origin <target>`.
4. Note the current commit with `git rev-parse HEAD`, so you can tell the user how to get back.
5. Run `git rebase origin/<target>`. If it finishes without a conflict, go to [finish](#finish). If it stops on a conflict, start the loop.

## Learn what the branch is for

Every resolution follows the change's intended behavior, so learn it before you touch a conflict.

When pr-babysit started this rebase, reuse the PR and ticket context it already gathered.

Otherwise, gather it from what the branch has. Not every task has a ticket, so a ticket only adds to this.

1. Find the branch. `git status` shows it. If it doesn't, read the `head-name` file at `git rev-parse --git-path rebase-merge/head-name`, or at `git rev-parse --git-path rebase-apply/head-name` when the first doesn't exist.

2. Read the branch's commits with `git log --oneline HEAD..ORIG_HEAD`, and the one that stopped with `git show --stat REBASE_HEAD`.
3. If the branch has a pull request, read its title and description with `gh pr view <branch> --json title,body`.
4. If the task has a ticket or issue, read it without changing it. In Visor, the task's first message says whether it's a Jira ticket ("You are working on Jira ticket KEY"). A local task or a chat has a key too, so never take a key from the branch name or PR title as a Jira key. For a Jira ticket, run `jira issue view "$ISSUE_KEY" --comments 5 --plain`. For a GitHub issue the PR or task links, run `gh issue view <number>`. Outside Visor, use a key the user gives you.

Gather these in one code mode script. Let the behavior they describe guide every resolution, including any acceptance criteria a ticket lists. If a tool such as `gh` or `jira` is missing or signed out, carry on with the commits and the code. Ask the user only when the intended behavior is still unclear.

## Resolve each file

Read the conflicted file. Then read enough nearby code, tests and history to answer these questions.

- How does the target branch work now?
- What was the replayed commit trying to do?
- What behavior does the change, its PR or its ticket expect?

During a rebase, `ours` and `theirs` look swapped. `ours` is stage 2 and the `HEAD` side of the markers. It holds the target branch plus the commits already replayed. `theirs` is stage 3 and the side labeled with a commit. It is the commit being replayed. Stage 1 is the common base. Do not choose a side from these labels alone.

```bash
git show --stat --oneline REBASE_HEAD           # the commit being replayed
git show REBASE_HEAD -- <path>                  # its change to this file
git log --oneline REBASE_HEAD~..HEAD -- <path>  # target-side commits that touched this file
git diff :1:<path> :2:<path>                    # the target side's change since the base
git ls-files -u -- <path>                       # which stages exist
git show :1:<path>                              # the base; use :2: for ours and :3: for theirs
```

To see the base inside each conflict hunk, run `git checkout --conflict=diff3 -- <path>` before you edit the file. It rewrites the file with fresh markers.

Then resolve the file.

- Decide from the change's intent and how the code behaves, not from where the markers fall.
- Keep the target branch's current architecture and carry the replayed commit's intended behavior onto it.
- If the target side changed an API or moved code, adapt the replayed change to the new shape. Do not restore outdated code.
- When both sides made independent changes that are both needed, keep both.
- Remove every conflict marker.

`git status` names each conflict's type. Handle modify/delete, rename, add/add and file mode conflicts on purpose, from what each side meant.

Stage each resolved path.

```bash
git add -- <path>   # keep the file as you resolved it
git rm -- <path>    # when deleting the file is the right resolution
```

## Check the result

```bash
git diff --name-only --diff-filter=U
git diff --cached --check
```

The first command must print nothing. The second must report no leftover conflict marker. Plain `git diff --check` misses markers in files you have already staged. Do not continue while unmerged paths or conflict markers remain.

Then run the narrowest check that covers the resolved files, such as the type checker or the tests beside them. Do not run broad test suites after every replayed commit unless you need one to decide a resolution.

## Continue

```bash
GIT_EDITOR=true git rebase --continue
```

`GIT_EDITOR=true` keeps the commit message as it is, so Git does not wait on an editor. Read Git's output and `git status`, then act on what they report.

- Git stopped on another conflict. Go back to step 1 of [the loop](#the-loop).
- Git says the previous cherry-pick is now empty. Make sure the target branch already has this commit's changes and the working tree and index hold nothing you meant to keep. Then run `git rebase --skip` and continue the loop.
- A hook or focused check failed because of your resolution. Fix the resolution, stage it and run `git rebase --continue` again.

## When to stop

Stop only when one of these is true:

- No rebase is in progress and you weren't asked to start one.
- The working tree has uncommitted changes when you'd start a rebase.
- Git metadata is damaged.
- A file or tool you need is unavailable.
- You cannot infer a safe resolution after reading the surrounding code, history and tests.
- You still can't tell what the change was meant to do after reading its commits, PR and code.

Leave the rebase in progress and tell the user what blocks you.

## Finish

When `git status` no longer reports a rebase in progress, run:

```bash
git status --short --branch
```

Report that the rebase completed, which conflicts you resolved and how, and any checks you ran. Do not push the rebased branch. When pr-babysit started the rebase, return to its workflow.
