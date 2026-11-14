# Repair an authorized PR

Apply the [authorization boundary](../SKILL.md) and [identity gates](context.md) before changes. Continue through focused local fixes without asking at each iteration; commits and pushes remain subject to those permissions.

## Resolve merge conflicts

When conflicts exist or the PR branch needs the latest target branch and fixes are authorized, rebase the PR branch onto the fetched target branch. Before rebasing, fetch the writable remote's PR branch, record its exact SHA, and confirm it still equals the PR's `headRefOid`. Fetch the target branch from the PR's base repository, then rebase onto that fetched commit.

```bash
git fetch <head-remote> refs/heads/<head-branch>
EXPECTED_REMOTE_SHA="$(git rev-parse FETCH_HEAD)"
test "$EXPECTED_REMOTE_SHA" = "$(gh pr view <pr> --repo owner/repo --json headRefOid -q .headRefOid)"
git fetch <base-remote> refs/heads/<base-branch>
git rebase FETCH_HEAD
```

If the rebase pauses for conflicts, follow the [merge-conflict workflow](../../merge-conflict/SKILL.md) until the rebase finishes. Use the PR and ticket context already collected by this workflow. If a safe resolution needs a human decision, stop and ask without aborting or discarding the in-progress rebase.

Validate the rebased result before pushing. Never rebase merges or use options that discard commits unless repository-specific instructions explicitly require them.

## Diagnose each failure

Inspect the failed job before editing:

```bash
gh run view <run-id> --log-failed
gh run view <run-id> --job <job-id> --log-failed
```

Then inspect the relevant workflow definition, changed code, tests, and repository history. Classify the failure as one of the following.

### Current-head code or configuration defect

The failure reproduces on the current head and traces to the PR's code, configuration, generated output, lockfile, or intended behavior. Implement a focused fix.

### Flaky or transient infrastructure failure

The evidence points to a runner, service, network, quota, or nondeterministic failure rather than the change. Immediately before rerunning, fetch both identities and require them to match:

```bash
gh pr view <pr> --json headRefOid -q .headRefOid
gh run view <run-id> --json headSha -q .headSha
```

If they differ, the run is superseded and must not be rerun. If they still match, rerun only the failed jobs once:

```bash
gh run rerun <run-id> --failed
gh run watch <run-id> --exit-status
```

A second occurrence is no longer presumed flaky. Diagnose it again as a defect or report an external blocker. Never create an empty commit just to retrigger CI.

### Superseded failure

The run SHA is no longer the PR head. Ignore it unless the current head reproduces the failure. Mark it historical in the final report if it explains an earlier fix.

### External or unrelated blocker

Examples include missing repository secrets, permission failures, an unavailable third-party service, a failing base branch, or an unrelated defect the ticket cannot safely repair.

Verify the evidence first. Avoid workarounds that expand scope. When no ticket-aligned fix exists, stop and give a precise blocker report.

## Implement the smallest correct fix

Trace the current-head defect to its cause and make a ticket-aligned fix. Add regression coverage when behavior is missing, and regenerate owned artifacts with their generator. Preserve meaningful checks and production behavior.

Run the narrowest local validation that reproduces the CI job first. Then run the repository-required affected checks for the touched area. Include formatting or generated-artifact verification when relevant.

Always inspect the result:

```bash
git diff --check
git status --short
git diff -- <touched-paths>
```

Do not substitute a broad full-repository suite for focused diagnosis. Do not skip repository-required hooks or checks to save time.

## Commit and push deliberately

Before committing, confirm that the PR head has not moved remotely. Stage only intended files:

```bash
git add -- <specific-paths>
git diff --cached --check
git diff --cached --stat
git commit -m "<direct repository-style message>"
```

Use a concise message that describes the fix. Include a ticket key only when repository history or hooks expect it. Do not amend earlier commits.

Resolve the correct writable remote for the PR head repository, then push explicitly. Use a normal push when history was not rebased:

```bash
git push <remote> HEAD:refs/heads/<head-branch>
```

After a rebase, use only an explicit lease tied to `EXPECTED_REMOTE_SHA`, which was recorded and verified immediately before the rebase:

```bash
git push \
  --force-with-lease=refs/heads/<head-branch>:"$EXPECTED_REMOTE_SHA" \
  <remote> HEAD:refs/heads/<head-branch>
```

Never use plain `--force` or an implicit lease. If either push is rejected because the remote moved, fetch and reassess both histories. Do not overwrite the new remote head. Fast-forward only when safe; otherwise stop and ask.

After a successful push:

1. Record the local commit SHA.
2. Confirm that `gh pr view <pr> --json headRefOid` reaches that SHA.
3. Refresh [current-head checks](checks.md) for the new head.

Every push invalidates all green conclusions from the previous head.

## Address review feedback

For each unresolved, non-outdated thread:

1. Understand the reviewer's concern in the ticket and diff context.
2. Verify the suggestion instead of applying it mechanically.
3. Implement it when it improves correctness, maintainability, security, accessibility, tests, or ticket behavior without violating scope.
4. If it conflicts with acceptance criteria or needs a product or architecture decision, explain the conflict and ask instead of guessing.
5. Validate, commit, push, and rerun all latest-head checks exactly as for a CI fix.

Leave review communication to the user. Do not post replies, resolve threads, dismiss reviews, or manufacture approval. Report which concerns were addressed and cite the fix commit when useful.

A remaining `CHANGES_REQUESTED` review may require the reviewer to review again even after every thread is addressed. Report that as a human approval gate, not a failed CI check.
