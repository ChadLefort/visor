# Read and address review feedback

`gh pr view` shows conversation comments and review summaries, but not inline threads or whether they're resolved. The GraphQL query below covers those.

## Read comments and reviews

```bash
gh pr view <pr> --json comments,reviews,latestReviews,reviewDecision
```

`reviews` and `latestReviews` carry each review's state, such as `APPROVED` or `CHANGES_REQUESTED`.

## Find unresolved threads

Replace OWNER, REPO and PR with literal values. The PR's URL holds the base repository's owner and name.

```bash
gh api graphql --paginate \
  -F owner=OWNER \
  -F repo=REPO \
  -F number=PR \
  -f query='
query($owner: String!, $repo: String!, $number: Int!, $endCursor: String) {
  repository(owner: $owner, name: $repo) {
    pullRequest(number: $number) {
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
}' \
  --jq '.data.repository.pullRequest.reviewThreads.nodes[] | select(.isResolved | not)'
```

`--paginate` fills in `$endCursor` until `hasNextPage` is false, and `--jq` runs on every page. Don't judge resolution from REST comments.

## Triage each thread

Work on threads that are:

- Unresolved, with `isResolved` false.
- Current, with `isOutdated` false.
- Actionable and technically sound.
- About the task, or about a regression the PR introduced.

Focus on existing human feedback. Questions, nits and outdated threads aren't mandatory fixes, so check each suggestion's merit and its relevance to the task. Some threads need no code, such as a question, a note or a decision that needs a person.

## Address a thread

Only when fixes are allowed:

1. Understand the reviewer's concern in the context of the task and the diff.
2. Verify the suggestion instead of applying it mechanically.
3. Make the change when it improves correctness, maintainability, security, accessibility, tests or the intended behavior and stays in scope.
4. If it conflicts with the acceptance criteria or needs a product or architecture decision, explain the conflict and ask. Don't guess.
5. Validate, commit, push and recheck the latest head as you would for a CI fix, following [fixes.md](fixes.md).

## Leave the conversation to the user

Never post replies, resolve threads, dismiss reviews or manufacture an approval. Report which concerns you addressed, citing the fix commit when it helps, and which decisions remain for a person.

A `CHANGES_REQUESTED` review can still need its reviewer to look again after every thread is addressed. Report that as a human approval gate, not a failed check.
