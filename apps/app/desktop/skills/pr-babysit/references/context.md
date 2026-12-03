# Identify the PR and its context

Gather only what the request needs. Pass the checks under "Before the first edit" before you change anything. A read-only request can report the PR's remote status without them, and without touching the checkout.

## Find the PR

Use the PR number or URL the user gave. Otherwise use the PR for the current branch, but only when that is unambiguous.

```bash
gh pr view <pr> --json number,title,url,state,isDraft,author,baseRefName,headRefName,headRefOid,isCrossRepository,headRepository,headRepositoryOwner
```

## Before the first edit

Run these together in one code mode script, and read their output once:

```bash
pwd
git rev-parse --show-toplevel
git status --short --branch
git branch --show-current
git rev-parse HEAD
git worktree list
git remote -v
gh repo view --json nameWithOwner -q .nameWithOwner
git fetch <head-remote> refs/heads/<head-branch>
git rev-parse FETCH_HEAD
```

Confirm each of these:

- The repository and PR match the request.
- The PR is open.
- This worktree is the one meant for the PR, and it has the PR's head branch checked out.
- Any uncommitted changes are your own work from this babysitting loop, or there are none.
- A writable Git remote points at exactly `headRepository.nameWithOwner` once you normalize its URL. A matching owner alone isn't enough. That remote is `<head-remote>`.
- Local `HEAD`, the fetched remote branch and `headRefOid` are the same SHA.

Fetching is always safe. If the clean local branch is strictly behind the remote branch, check that `git merge-base --is-ancestor HEAD FETCH_HEAD` succeeds, then fast-forward with `git merge --ff-only FETCH_HEAD`.

Stop and ask when the branch diverged before this loop started, is checked out in another worktree, holds changes you don't recognize, or the writable remote is ambiguous. Don't switch branches or reset.

Rebase and `--force-with-lease` come later, only once these identities match, and only for the target-branch rebase in [fixes.md](fixes.md).

Never enter or change a sibling worktree just because it has a related branch.

## Learn what the PR should do

A task may have a Jira ticket, a GitHub issue or no ticket at all. Work out which before you read one:

- Inside Visor, the task's first message starts with either "You are working on Jira ticket KEY" or "You are working on the local task KEY". Only the first kind has a Jira ticket. Local tasks and chats have keys too, so never infer a Jira key from a branch name, a PR title or any key-shaped string.
- Outside Visor, use a Jira key only when the user gives one.
- A GitHub issue counts when the user names it or the PR links it. `gh pr view <pr> --json closingIssuesReferences` lists the issues the PR links.

When there is a ticket or issue, read its description, acceptance criteria and recent comments without changing it. For example, run `jira issue view KEY --comments 5` for a Jira ticket, or `gh issue view <number> --comments` for a GitHub issue. For a local task or a chat, skip every Jira step. Never require a ticket or a tracker CLI.

Then read the PR itself:

```bash
gh pr view <pr> --json title,body,baseRefName,headRefName,headRefOid,reviews,comments
gh pr diff <pr> --name-only
git log --oneline <base>..HEAD
```

Here `<base>` is the fetched target branch, such as `origin/main`.

Work out the intended behavior, the regression risks and the scope from the ticket, the PR description, its commits, the diff, the feedback and the task's own description. You don't need a separate plan.

Without a ticket, carry on from the PR and the task when their intent is clear. Ask only when missing or conflicting intent blocks a safe fix.

Load the repository's own implementation, testing and CLI skills when they match a failure. Follow the repository's commands and conventions over the generic advice here.
