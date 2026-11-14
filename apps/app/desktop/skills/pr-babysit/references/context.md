# PR identity and task context

Use only the context needed for the request. The branch mutation gates below are required before edits; an inspect-only request can report remote status without changing the checkout.

## Establish identity and safety

Resolve the PR number or URL from the user. If the user did not provide one, use the PR for the current branch only when it is unambiguous.

Before changing anything, run:

```bash
pwd
git rev-parse --show-toplevel
git status --short --branch
git branch --show-current
git rev-parse HEAD
git worktree list
gh repo view --json nameWithOwner -q .nameWithOwner
gh pr view <pr> --json number,title,url,state,isDraft,author,baseRefName,headRefName,headRefOid,isCrossRepository,headRepository,headRepositoryOwner
```

Confirm all of the following:

- The repository and PR match the request.
- The PR is open.
- The current worktree is intended for the PR, and the checked-out branch is the PR head branch.
- Existing uncommitted changes are known work from the current babysitting loop or there are none.
- `headRepository.nameWithOwner` exactly matches the normalized owner/repository identity of a writable Git remote. Owner alone is not enough.
- Local `HEAD`, that remote's PR branch, and `headRefOid` match before the first edit.

Fetching is safe. If the clean local branch is strictly behind its mapped remote, fast-forward it only after proving local `HEAD` is an ancestor. If it has diverged before this babysitting loop, is checked out in another worktree, contains unknown changes, or the writable remote is ambiguous, stop and ask. Do not switch or reset. Rebase and `--force-with-lease` are allowed only after the initial identities match and only for target-branch synchronization under the authorized repair workflow.

Never enter or modify a sibling worktree just because it has a related branch.

## Build the ticket and review context

Find the issue key in this order:

1. An issue explicitly named by the user
2. The PR branch, title, or body
3. Linked PR metadata

If a tracker CLI is available, read the issue, acceptance criteria, and recent relevant comments without modifying the issue. Also inspect:

```bash
gh pr view <pr> --json title,body,baseRefName,headRefName,headRefOid,reviews,comments

gh pr diff <pr> --name-only
git log --oneline <base>..HEAD
```

Use the ticket, PR description, affected diff, and relevant feedback to determine intended behavior, regression risks, and scope. Do not require a separate planning artifact.

If there is no ticket, continue from the PR context when intent is clear. Ask only when missing or conflicting intent prevents a safe fix.

Load repository-specific implementation, testing, and CLI skills when they match the failure. Follow the repository's commands and conventions over generic advice.
