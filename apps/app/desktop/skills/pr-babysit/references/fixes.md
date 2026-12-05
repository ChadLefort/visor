# Fix the PR

Use this only when the request allows fixes, as [SKILL.md](../SKILL.md#what-the-request-allows) says, and only after the checks in [context.md](context.md#before-the-first-edit) pass. Work through local fixes without asking at each step. Commits and pushes stay within those permissions.

## Rebase onto the target branch

Rebase when the PR has conflicts (`mergeable` is `CONFLICTING`) or needs the latest target branch.

1. Fetch the PR branch from its writable remote, and confirm its SHA still equals `headRefOid`:

   ```bash
   git fetch <head-remote> refs/heads/<head-branch>
   git rev-parse FETCH_HEAD
   gh pr view <pr> --repo OWNER/REPO --json headRefOid -q .headRefOid
   ```

   Write that SHA down. The push after the rebase needs it as a literal value, and a shell or script variable may not last that long.

2. Fetch the target branch from the PR's base repository, and rebase onto it:

   ```bash
   git fetch <base-remote> refs/heads/<base-branch>
   git rebase FETCH_HEAD
   ```

3. If the rebase stops on conflicts, finish it with the [merge-conflict skill](../../merge-conflict/SKILL.md), using the PR and task context you already have. If a safe resolution needs a human decision, stop and ask. Leave the rebase in progress, and don't abort or discard it.
4. Validate the rebased result before you push it.

Don't pass `--rebase-merges` or any option that drops commits, unless the repository's instructions require it.

## Diagnose each failure

Read the failed logs before you edit. List the run's jobs with `--jq` (to keep large step lists under the 50KB shell limit) and read the failed jobs' logs, all in one code mode script:

```bash
gh run view <run-id> --json jobs --jq '[.jobs[] | {name, databaseId, conclusion}]'
gh run view <run-id> --job <job-id> --log-failed
```

`gh run view <run-id> --log-failed` gives every failed job's log at once when the run is small.

Then read the workflow definition, the changed code, the tests and the history. Put the failure in one of these classes.

### A defect on the current head

It reproduces on the current head and traces to the PR's code, configuration, generated output, lockfile or intended behavior. Fix it as the next section says.

### Flaky or transient infrastructure

The evidence points at a runner, a service, the network, a quota or nondeterminism rather than the change. Right before you rerun, check that the run belongs to the current head:

```bash
gh pr view <pr> --json headRefOid -q .headRefOid
gh run view <run-id> --json headSha -q .headSha
```

If they differ, the run is superseded. Don't rerun it. If they match, rerun only its failed jobs, once:

```bash
gh run rerun <run-id> --failed
```

Then wait for it as [checks.md](checks.md#watch-the-current-head) describes.

A second failure means it's no longer presumed flaky. Diagnose it again as a defect, or report an external blocker. Never push an empty commit to retrigger CI.

### Superseded

The run's SHA is no longer the PR head. Ignore it unless the current head reproduces the failure. If it explains an earlier fix, call it history in the report.

### External or unrelated

Examples are missing repository secrets, permission failures, an unavailable third-party service, a failing base branch, or an unrelated defect outside the PR's scope. Verify the evidence first. Avoid workarounds that widen the scope. When no fix fits the task, stop and report the exact blocker.

## Make the smallest correct fix

- Trace the defect to its cause, and fix that in line with the task.
- Add a regression test when the behavior had none. Regenerate generated files with their generator.
- Keep meaningful checks and production behavior intact.
- First run the narrowest local command that reproduces the CI job. Then run the repository's required checks for the area you touched, including formatting and generated-file checks when they apply.
- Don't replace focused diagnosis with a full-repository suite. Don't skip required hooks or checks to save time.

Inspect the result:

```bash
git diff --check
git status --short
git diff -- <touched-paths>
```

## Commit and push

Before you commit, check that `headRefOid` still equals the remote SHA you last saw. Then stage only the files you meant to change:

```bash
git add -- <specific-paths>
git diff --cached --check
git diff --cached --stat
git commit -m "<short message in the repository's style>"
```

Write a short message that says what the fix does. Add a ticket key only when the repository's history or hooks expect one. Never amend an earlier commit.

Push to the writable remote for the PR's head repository, and name the branch. Without a rebase, push normally:

```bash
git push <head-remote> HEAD:refs/heads/<head-branch>
```

After a rebase, push only with an explicit lease on the SHA you recorded right before the rebase:

```bash
git push --force-with-lease=refs/heads/<head-branch>:<recorded-sha> \
  <head-remote> HEAD:refs/heads/<head-branch>
```

Never use a plain `--force` or a lease without an expected SHA. If the remote rejects either push because it moved, fetch and compare both histories. Don't overwrite the new remote head. Fast-forward when that's safe, and otherwise stop and ask.

After a successful push:

1. Record the new local commit SHA.
2. Check that `gh pr view <pr> --json headRefOid` shows that SHA.
3. Take a new snapshot with [checks.md](checks.md). A push voids every green result from the old head.
