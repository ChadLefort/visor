# Watch and verify the latest head

Watching never allows reruns, repairs or deploy actions. See [what the request allows](../SKILL.md#what-the-request-allows).

The PR's head SHA, `headRefOid`, names one iteration. Every conclusion belongs to one SHA. Never combine results from different head SHAs into one summary.

## Take a snapshot

Take the four reads below in one code mode script.

Read the PR's state and mergeability:

```bash
gh pr view <pr> --json state,headRefOid,headRefName,baseRefName,mergeable,mergeStateStatus
```

List the checks. `bucket` sorts each `state` into `pass`, `fail`, `pending`, `skipping` or `cancel`:

```bash
gh pr checks <pr> --json name,state,bucket,workflow,link
```

Read the rollup too, because check runs and legacy status contexts use different fields. Filter with `--jq` so large rollups stay under the 50KB shell limit:

```bash
gh pr view <pr> --json headRefOid,statusCheckRollup --jq '{
  headRefOid,
  checks: [.statusCheckRollup[] | {
    type: .__typename,
    name: (.name // .context),
    workflow: .workflowName,
    status,
    result: (.conclusion // .state),
    link: (.detailsUrl // .targetUrl)
  }]
}'
```

List the workflow runs for the head SHA:

```bash
gh run list --branch <head-branch> --commit <head-sha> --limit 100 \
  --json databaseId,headSha,status,conclusion,event,name,url,workflowDatabaseId
```

Without `--json`, `gh pr checks` exits 1 when a check failed and 8 while checks are pending. Neither code means the command broke, so a script that runs it mustn't treat them as errors.

### Mergeability

- `mergeable` is `MERGEABLE`, `CONFLICTING` or `UNKNOWN`.
- `UNKNOWN` means GitHub is still working it out. Give it time and check again. It never proves the PR has no conflicts.
- On `CONFLICTING`, a read-only request reports the conflict. With fixes allowed, rebase as [fixes.md](fixes.md#rebase-onto-the-target-branch) says.
- Check again whenever the target branch moves, and before you call the PR done.

### Current and superseded runs

- Keep only runs whose `headSha` equals `headRefOid`. Don't filter by event. Runs from `push`, `workflow_run` and repository follow-on workflows add checks too.
- A check with the same name from an older SHA is history, not a current failure.
- When a newer push cancels runs on the old head, those runs are superseded. They aren't failures of the new head.
- One push can start the same workflow twice on the same head, and a `cancel-in-progress` concurrency group then cancels the older copy. That cancelled run is a superseded duplicate when a newer run of the same workflow file exists for the same `headSha`. Compare `workflowDatabaseId`, since two workflows can share a name, and treat the higher `databaseId` as newer.
- `gh pr checks` still lists a duplicate's jobs as cancelled, and their links name the cancelled run's ID. Judge the workflow by its newest run, call the duplicate superseded in the report, and never rerun it. A rerun only repeats work that already passed.
- A cancelled run with no newer copy on the head is a real cancellation. It stays on the worklist.

### Acceptable results

On the latest head:

- `SUCCESS` passes.
- `NEUTRAL` or `SKIPPED` passes only when the workflow's conditions make it expected. Otherwise the check needs `SUCCESS`.
- A check run whose `status` isn't `COMPLETED` is unfinished, and so is a status context in `PENDING` or `EXPECTED`.
- `FAILURE`, `ERROR`, `TIMED_OUT`, `ACTION_REQUIRED` and `STARTUP_FAILURE` are failures.
- `CANCELLED` and `STALE` fail, except for a superseded duplicate as described above.

## Build the worklist

Put these on one list:

- Failed or cancelled checks on the current head, leaving out superseded duplicates.
- Pending checks and workflow runs on the current head.
- Unresolved, current, actionable review feedback, as [github-review.md](github-review.md) describes.
- Any external blocker you can already see.

## Watch the current head

Wait until every check and workflow run on the current head has finished. Either way works:

- GitHub CLI's blocking watches. `gh pr checks --watch` also follows external status contexts, and `gh run watch` on each current-head run makes workflow completion explicit.

  ```bash
  gh pr checks <pr> --watch --interval 15
  gh run watch <run-id> --exit-status
  ```

- A bounded poll in code mode. Take the snapshot, `sleep` at least 15 seconds in the shell, and take it again until nothing is pending, the head SHA changes or a deadline you set passes. Return the final snapshot. A deadline that passes with checks still pending isn't a failure, so start another bounded wait.

Watch or poll independent runs in parallel when you can.

- Every wait has a bound. Never poll without a deadline or faster than every 15 seconds.
- GitHub CLI may suggest `gh event listen`. It's a preview that misses events from before it starts, so don't use it.
- If a watch exits early or with an unexpected status, treat the result as unknown and take a fresh snapshot. Don't explain it away as a network error and call the PR green.
- After each watch, read the PR again. If `headRefOid` changed, drop every conclusion about the old head and take a new snapshot.
- Don't call the PR green because the first jobs passed. Wait for downstream jobs, matrix shards, report-merging jobs, deployments and external status contexts on the latest head.
- When the repository has delayed or `workflow_run` checks, expect those workflows and allow their documented trigger delay.

## Confirm green

With fixes allowed, keep going through diagnose, fix, validate, commit, push and watch until one final snapshot shows all of these for the same SHA. A read-only request stops at the observation or watch result and reports failures instead of fixing them.

- The PR is still open, and `headRefOid` didn't change during the final check.
- `mergeable` is `MERGEABLE` against the current target branch.
- Local `HEAD`, the remote PR branch and `headRefOid` are the same SHA.
- The worktree is clean, and the local branch has no unpushed commits.
- Every check and workflow run on the latest head has finished with an acceptable result.
- At least one expected check exists. A PR with no checks isn't green.
- Allowed, actionable review feedback is addressed, or the report names the human decision it still needs.

Prove it with two matching snapshots:

1. After every known watch ends, list the runs for the head SHA again, with no event filter. Watch any new current-head run.
2. Record a snapshot of the head SHA, the sorted check names and states, the current-head workflow runs, and the IDs and update times of unresolved review threads.
3. Wait one interval, at least as long as the watch interval, with a shell `sleep`. Steps 2 to 4 fit in one script.
4. Record a second snapshot. The two must match, and every check must have finished.

If the SHA, the set of checks or runs, any state or the feedback changed, go back into the loop. Never poll without a bound.

Stop short of green only for a concrete safety or external blocker:

- You lost authorization.
- The branch state is ambiguous or diverged.
- Credentials or permissions are missing.
- Infrastructure keeps failing.
- The base branch fails for reasons unrelated to the PR.
- The ticket, the task or a review needs a human decision.

Don't spin through retries or speculative commits.

## Report

Count the checks by result. Read `gh pr checks <pr> --json name,bucket` in code mode and return the total and the names in each bucket: `pass` (passed), `skipping` (skipped), `fail` (failed), `cancel` (cancelled) and `pending`.

Leave superseded duplicates out of `cancelled`.

Keep the report short and cover:

- What the PR does, based on the final diff.
- The PR number or URL and the final head SHA.
- The final merge-conflict status against the target branch.
- Each failure you found and its cause or class.
- The fix commits and pushes you made.
- The focused and repository-required validation you ran.
- Final check totals for passed, skipped or neutral, failed, cancelled and pending.
- Review feedback you addressed, and any human gate left.
- Whether the worktree is clean and in sync with the remote.

Label failures from superseded heads as history. Never call the PR green unless the final snapshot meets every condition under "Confirm green". Never merge the PR.
