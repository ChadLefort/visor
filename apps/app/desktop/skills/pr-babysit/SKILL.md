---
name: pr-babysit
description: "Inspect or drive an open GitHub PR toward green checks, resolving conflicts and actionable feedback when authorized. Never merge the PR."
compatibility: Requires Git and an authenticated GitHub CLI. Ticket access and repository-specific validation tools may also be required.
---

# Babysit a pull request

Get the PR ready to merge: no conflicts with the target branch and green CI checks on the latest head. Report any remaining human approval gates separately.

Use the PR specified by the user, or the open PR for the current branch when none is specified.

A project or team may keep an add-on skill with its own rules for this one. When the workflow or the owner names one, read it too and follow its rules on top of these.

Existing human feedback is context for focused fixes.

For authorized fixes, continue through diagnosis, focused validation, and the commit/push loop until the latest head meets the completion criteria or a concrete blocker remains. Read-only requests stop at the requested observation or summary.

## Authorization boundary

A request to **babysit**, **drive green**, or **fix the checks/comments** authorizes editing, focused validation, ordinary commits, pushes to that PR's branch, and rebasing the PR branch onto the latest target branch when needed. A rebased published branch may be pushed only with an explicit `--force-with-lease` tied to the previously observed remote SHA. Continue without asking after every iteration.

A request only to **inspect**, **watch**, **summarize**, or **look at comments** is read-only. Do not edit, commit, push, rerun workflows, reply, or resolve threads unless the user also asks for fixes.

This skill never authorizes any of the following:

- Merging or closing the PR
- Approving or dismissing reviews
- Changing labels or milestones
- Editing the PR title or body
- Rewriting published history except the authorized target-branch rebase described above
- Modifying the ticket
- Deploying, approving deployment gates, or mutating shared data

## Non-negotiable rules

- Work only in the intended repository, PR branch, and worktree.
- Preserve pre-existing or unrelated work. Never clean, stash, restore, or discard it.
- Never use `git reset --hard`, amend, plain `--force`, `git commit --no-verify`, or destructive cleanup. Rebase and `--force-with-lease` are allowed only for the authorized target-branch synchronization described above.
- Never weaken tests, lint, typechecking, security checks, coverage thresholds, assertions, or workflow gates merely to obtain green status.
- Do not make broad upgrades or unrelated refactors for a focused failure.
- Do not fix failures from superseded heads unless the latest head still has the problem.
- Do not blindly rerun failures. Read the failed logs and classify the cause first.
- Do not expose tokens, credentials, environment values, or raw logs. Quote only the diagnostic lines needed to explain the cause.
- Treat Jira or another linked ticket system as read-only.

## Choose the workflow

- Establish the repository, PR, head, and relevant ticket context with [context.md](references/context.md). Apply its clean-branch and remote-identity gates before edits, not as a prerequisite to read-only reporting.
- For **inspect/watch**, use [checks.md](references/checks.md) for latest-head identity, blocking watches, and a bounded final snapshot. Do not load the repair commands unless fixes are authorized.
- For **fix/drive green**, use [fixes.md](references/fixes.md) to rebase onto the target branch, diagnose failures, validate, and push deliberately. If the rebase pauses for conflicts, use the focused [merge-conflict workflow](../merge-conflict/SKILL.md) to finish it, then return to the repair and current-head checks. Stricter repository authorization rules still apply.
- For **review feedback**, read [github-review.md](references/github-review.md) only when the PR summary lacks the needed comments or thread state. Leave GitHub communication and thread resolution to the user.

## Completion

A green claim requires the same latest SHA to be conflict-free, synchronized locally and remotely, and terminal with all expected checks acceptable, as defined in [checks.md](references/checks.md). Report remaining human approval gates separately. No checks or unknown mergeability is not proof of readiness.

For read-only work, report the observed SHA and status without claiming local fixes or synchronization. For authorized repairs, report fixes and pushes, relevant validation, current-head check totals, worktree state, and any precise blocker. Never merge the PR.
