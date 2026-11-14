# Query GitHub reviews and checks

Load this reference when PR comments, unresolved review threads, or ambiguous check state are part of the babysitting work.

## Resolve repository coordinates

```bash
REPO_WITH_OWNER="$(gh repo view --json nameWithOwner -q .nameWithOwner)"
OWNER="${REPO_WITH_OWNER%%/*}"
REPO="${REPO_WITH_OWNER#*/}"
PR=<number>
```

Keep the PR number separate from the repository coordinates. Always pass the requested repository explicitly when the current directory could be ambiguous.

## Read conversation comments, inline comments, and reviews

PR conversation comments use the Issues API:

```bash
gh api --paginate "repos/$OWNER/$REPO/issues/$PR/comments" \
  --jq '.[] | {id,author:.user.login,created_at,updated_at,body,html_url}'
```

Inline review comments use the Pulls API:

```bash
gh api --paginate "repos/$OWNER/$REPO/pulls/$PR/comments" \
  --jq '.[] | {id,in_reply_to_id,author:.user.login,path,line,original_line,commit_id,created_at,updated_at,body,html_url}'
```

Review submissions expose approval or change-request state:

```bash
gh api --paginate "repos/$OWNER/$REPO/pulls/$PR/reviews" \
  --jq '.[] | {id,author:.user.login,state,submitted_at,commit_id,body,html_url}'
```

Do not infer unresolved-thread state from REST comments alone. Use GraphQL review threads.

## Find unresolved review threads

```bash
gh api graphql --paginate --slurp \
  -F owner="$OWNER" \
  -F repo="$REPO" \
  -F number="$PR" \
  -f query='
query($owner: String!, $repo: String!, $number: Int!, $endCursor: String) {
  repository(owner: $owner, name: $repo) {
    pullRequest(number: $number) {
      headRefOid
      reviewDecision
      reviewThreads(first: 100, after: $endCursor) {
        pageInfo { hasNextPage endCursor }
        nodes {
          id
          isResolved
          isOutdated
          path
          line
          originalLine
          comments(first: 100) {
            nodes {
              databaseId
              author { login }
              body
              createdAt
              updatedAt
              url
            }
          }
        }
      }
    }
  }
}'
```

`--paginate` supplies `$endCursor` until `hasNextPage` is false, and `--slurp` wraps the page responses in an outer array. Inspect every page instead of assuming the first 100 threads are complete.

Prioritize threads that are:

- `isResolved == false`
- `isOutdated == false`
- Actionable and technically valid
- Relevant to the ticket or to a regression introduced by the PR

An unresolved thread may not require code. It may be a question, reviewer note, or decision that needs human input.

## Leave review communication to the user

Use these queries to read existing human feedback. Do not post replies, resolve threads, or dismiss reviews. Summarize addressed concerns and remaining human decisions for the user.

## Summarize the latest-head checks

```bash
gh pr checks "$PR" \
  --json name,state,bucket,workflow,link \
  --jq '{
    total: length,
    pending: [.[] | select(.bucket == "pending") | .name],
    failed: [.[] | select(.bucket == "fail") | .name],
    cancelled: [.[] | select(.bucket == "cancel") | .name],
    skipped: [.[] | select(.bucket == "skipping") | .name],
    passed: [.[] | select(.bucket == "pass") | .name]
  }'
```

Also inspect the raw rollup because GitHub check runs and legacy status contexts use different fields:

```bash
gh pr view "$PR" --json headRefOid,statusCheckRollup \
  --jq '{
    headRefOid,
    checks: [.statusCheckRollup[] | {
      type: .__typename,
      name: (.name // .context),
      status,
      result: (.conclusion // .state),
      detailsUrl: (.detailsUrl // .targetUrl)
    }]
  }'
```

For the final latest head:

- Accept `SUCCESS`.
- Accept `NEUTRAL` or `SKIPPED` only after confirming that the workflow condition makes it expected.
- Treat `QUEUED`, `IN_PROGRESS`, `PENDING`, and `EXPECTED` as unfinished.
- Treat `FAILURE`, `ERROR`, `TIMED_OUT`, `ACTION_REQUIRED`, and `STARTUP_FAILURE` as failures.
- Treat `CANCELLED` or `STALE` as unacceptable for the current head unless repository behavior proves the context is expected. A cancellation from an older superseded SHA is not part of the current-head result, and neither is a superseded duplicate on the current head: a cancelled run with a newer run of the same workflow (same `workflowDatabaseId`) for the same SHA, as described in [checks.md](checks.md). Leave those duplicates out of the `cancelled` count above; their job links name the cancelled run's id.

List workflow runs and filter them to the exact current SHA:

```bash
HEAD_SHA="$(gh pr view "$PR" --json headRefOid -q .headRefOid)"
HEAD_BRANCH="$(gh pr view "$PR" --json headRefName -q .headRefName)"

gh run list --branch "$HEAD_BRANCH" --commit "$HEAD_SHA" --limit 100 \
  --json databaseId,headSha,status,conclusion,event,name,url,workflowDatabaseId
```

Never combine results from multiple head SHAs into one green or failing summary.
