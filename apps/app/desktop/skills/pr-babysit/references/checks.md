# Watch and verify the latest PR head

Follow the [authorization boundary](../SKILL.md). Watching does not authorize reruns, repairs, or deployment actions.

## Check mergeability and capture the latest head

```bash
gh pr view <pr> --json headRefOid,baseRefName,mergeable,mergeStateStatus
```

If mergeability is unknown, allow GitHub to calculate it and check again. Unknown is not proof that the PR has no conflicts.

When conflicts exist, report them for read-only requests. For authorized repairs, use [conflict resolution](fixes.md#resolve-merge-conflicts).

Recheck mergeability whenever the target branch moves and before declaring completion.

Treat the PR head SHA as the identity of one monitoring iteration:

```bash
gh pr view <pr> --json headRefOid,statusCheckRollup

gh pr checks <pr> --json name,state,bucket,workflow,link

gh run list --branch <head-branch> --commit <head-sha> --limit 100 \
  --json databaseId,headSha,status,conclusion,event,name,url,workflowDatabaseId
```

Filter workflow runs to the exact `headRefOid`, but do not limit discovery to the `pull_request` event. `push`, `workflow_run`, and repository-specific follow-on workflows can contribute checks. A similarly named check from an older SHA is historical evidence, not a current failure.

Review feedback is another input to the same iteration. Read PR conversation, reviews, inline comments, and unresolved review threads. Use [github-review.md](github-review.md) for API queries when `gh pr view` does not expose enough detail.

Create one worklist containing:

- Failed or cancelled checks on the current head, except superseded duplicates (below)
- Pending current-head checks and workflows
- Unresolved, non-outdated, actionable review feedback
- Any external blocker already visible

Focus on existing human feedback. Questions, nits, and outdated threads are not mandatory fixes; verify their technical merit and relevance to the ticket.

## Watch current-head checks

Use GitHub's blocking watch commands instead of a manual sleep-and-poll loop:

```bash
gh pr checks <pr> --watch --interval 15

gh run watch <current-head-run-id> --exit-status
```

Watch independent current-head workflow runs in parallel when practical. `gh pr checks --watch` helps with external status contexts; exact `gh run watch` commands make workflow completion explicit.

After each watch completes or fails, fetch the PR metadata again. If `headRefOid` changed, discard conclusions about the old head and refresh [current-head checks](checks.md). Cancelled old-head workflows caused by a newer push are superseded, not failures of the new head.

One push can also start the same workflow twice on the **same** head, and a `cancel-in-progress` concurrency group then cancels the older copy. A cancelled run is a superseded duplicate when a newer run (higher `databaseId`) of the same workflow file (same `workflowDatabaseId`, since two workflows can share a name) exists for the same `headSha`; `gh pr checks` still lists its jobs as cancelled. Judge that workflow by the newest run only, label the duplicate as superseded in the report, and do not rerun it: a rerun only restarts work that already passed. A cancelled run with no newer copy on the head is a real cancellation and stays on the worklist.

Never hand-roll `sleep` or `seq` polling loops around `gh pr checks`. When a blocking watch exits early or with an unexpected status, treat its result as unknown and take a fresh snapshot; do not explain it away as a network error and call the PR green.

Do not declare success merely because the first jobs are green. Wait for downstream jobs, matrix shards, report-merging jobs, deployments, and external status contexts that belong to the latest head.

## Converge and finish

For authorized repairs, continue the diagnose, fix, validate, commit, push, and watch loop until one final snapshot proves all of the following for the same SHA. For read-only requests, stop at the requested observation or watch result and report failures instead of entering the repair loop:

- The PR is still open and `headRefOid` did not change during final verification.
- GitHub reports no merge conflicts with the current target branch; unknown mergeability is not acceptable.
- Local `HEAD`, the mapped remote branch, and PR `headRefOid` are identical.
- The worktree is clean and the local branch has no unpushed commit.
- Every latest-head check and workflow is terminal.
- Every latest-head check has an acceptable terminal conclusion.
- `NEUTRAL` or `SKIPPED` is acceptable only when the workflow condition makes it expected; otherwise success is required.
- No latest-head check is pending, failed, timed out, action-required, startup-failed, cancelled without a newer copy on the same head, or stale.
- At least one expected check exists; no checks do not prove green status.
- Authorized, actionable review feedback is addressed, or any remaining human decision is reported clearly.

Confirm green status with two matching snapshots:

1. After all known watches finish, discover runs again without an event filter. Watch any newly registered current-head run.
2. Build a snapshot from the head SHA, the sorted check contexts and states, the current-head workflow runs, and the unresolved review-thread IDs and update times.
3. Wait one bounded quiescence interval, at least as long as the check watch interval.
4. Build a second snapshot. Both must be identical and terminal.

When the repository defines delayed or `workflow_run` checks, include the expected workflows and their documented trigger latency. If the SHA, the check or run set, a state, or the feedback changes, restart the loop. Never use an unbounded polling loop.

Stop short of green only for a concrete safety or external blocker:

- Lost authorization
- Ambiguous or diverged branch state
- Missing credentials or permissions
- Persistent infrastructure failure
- An unrelated base branch failure
- A ticket or review conflict that needs a human decision

Do not spin through retries or speculative commits.

## Report the result

Report concisely:

- What the PR actually does, based on the final diff
- PR number or URL and final head SHA
- Final merge-conflict status against the target branch
- Each failure found and its classification or root cause
- Fix commits and pushes made
- Focused and repository-required validation run
- Final check totals by passed, skipped or neutral, failed, cancelled, and pending
- Review comments addressed and any unresolved human gate
- Worktree and remote synchronization state

Clearly label failures from superseded heads as historical. Never claim the PR is green unless the final latest-head snapshot meets every completion criterion above. Do not merge the PR.
