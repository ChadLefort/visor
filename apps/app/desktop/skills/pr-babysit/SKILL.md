---
name: pr-babysit
description: Check on an open GitHub pull request, or drive it to green by fixing CI failures, merge conflicts and actionable review feedback until its latest commit passes. Use it when asked to watch, babysit or fix a PR, not to write its description, review its code or merge it.
compatibility: Requires Git and an authenticated GitHub CLI. Reading a linked ticket needs its tracker's CLI, and the repository may need its own validation tools.
---

# Babysit a pull request

Get the PR ready to merge. Its latest commit has no conflicts with the target branch, and its CI checks pass. Human approvals are separate gates, so report any that remain. Never merge the PR.

Work on the PR the user names. If they name none, use the open PR for the current branch when that is unambiguous.

A project or team may keep an add-on skill with its own rules for this one. When the workflow or the owner names one, read it too and follow its rules on top of these.

## Steps

1. Decide how far the request lets you go. See [what the request allows](#what-the-request-allows).
2. Identify the PR, the repository and any linked ticket or issue with [context.md](references/context.md). Its branch and remote checks must pass before your first edit. A read-only request doesn't need them.
3. Snapshot the latest head's mergeability, checks and workflow runs with [checks.md](references/checks.md).
4. Read the review feedback with [github-review.md](references/github-review.md).
5. Build one worklist from the snapshot and the feedback, as checks.md describes.
6. For a read-only request, watch or report as asked, then stop. Don't load fixes.md.
7. With fixes allowed, work the list with [fixes.md](references/fixes.md). If its rebase stops on conflicts, finish the rebase with the [merge-conflict skill](../merge-conflict/SKILL.md), then come back here.
8. After each push, go back to step 3 for the new head. Results from an older head no longer count.
9. When nothing on the list is left to fix, watch the checks to the end and confirm green with two matching snapshots, as checks.md describes.
10. Report as checks.md describes.

Keep looping without asking between iterations. Stop when the PR is green or a concrete blocker remains.

If feedback or a fresh read of the ticket or task shows the PR misses an acceptance criterion or needs real rework, and the workflow that started you can send work back to an earlier stage, do that instead of patching it here.

## What the request allows

A request to babysit the PR, drive it to green, or fix its checks or comments lets you:

- Edit files and run focused validation.
- Make ordinary commits and push them to the PR's branch.
- Rebase the PR branch onto the latest target branch when it needs it. Push the rebase only with `--force-with-lease` set to the remote SHA you recorded before rebasing.
- Rerun a flaky run's failed jobs once, as fixes.md describes.

A request only to inspect, watch, summarize or read comments is read-only. Don't edit, commit, push, rerun workflows, reply or resolve threads unless the user also asks for fixes.

No request to this skill allows:

- Merging or closing the PR.
- Approving or dismissing reviews.
- Changing labels or milestones.
- Editing the PR title or body.
- Rewriting published history, apart from the rebase above.
- Changing the ticket, beyond a move the user or the workflow asks for.
- Deploying, approving a deployment gate or changing shared data.

Where the repository's own rules are stricter, follow them.

## Rules

- Work only in the intended repository, PR branch and worktree.
- Keep pre-existing and unrelated work. Never clean, stash, restore or discard it.
- Never run `git reset --hard`, `git commit --amend`, `git commit --no-verify`, a plain `--force` push or destructive cleanup. Rebase and `--force-with-lease` are only for the target-branch rebase.
- Never weaken tests, lint, type checks, security checks, coverage thresholds, assertions or workflow gates to turn a check green.
- Keep fixes focused. No broad upgrades or unrelated refactors.
- Run a single independent command, such as one `gh pr view`, as a direct shell call. Put dependent command chains, loops over checks, runs or threads, JSON reshaping and polling in one code mode script. Inside a script, wait with a shell `sleep`.
- Leave failures from older heads alone unless the latest head still has them.
- Don't rerun a failure blindly. Read its logs and classify it first.
- Don't print tokens, credentials, environment values or raw logs. Quote only the lines that explain a failure.
- Treat the linked ticket or issue as read-only, whatever tracker holds it. Move it only when the user or the workflow says to, and never comment on it.

## When it's done

Call the PR green only when one final snapshot meets every condition in [checks.md](references/checks.md#confirm-green). In short, that is no conflicts, one SHA locally, on the remote and as the PR head, a clean worktree, and every expected check finished with an acceptable result. A PR with no checks, or with unknown mergeability, isn't green.

Report human approval gates separately from the checks. For read-only work, report the SHA and status you saw, without claiming fixes or a synced branch. Never merge the PR.
