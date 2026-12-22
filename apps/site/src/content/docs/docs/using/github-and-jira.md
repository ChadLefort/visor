---
title: GitHub, Jira and usage
description: Filter pull requests and runs, review and merge, read the Jira board, link chats and read usage.
---

## Addresses and saved filters

Each view has its own route, `/chat`, `/work`, `/todos`, `/calendar`, `/code`, `/github`, `/jira`, `/servers`, `/bot`, `/usage`, and `/settings`, followed by an ID like `/work/PROJ-123`.

URL search parameters keep layout choices, including collapsed sidebars and terminals, plus filters on GitHub, Jira, and Crons like `?show=ready` or multi-value lists.

Filter menus take multiple picks. Choices within one menu or section match any pick, while separate menus or sections narrow each other. For example, Working and Jira shows working Jira tickets, while Jira and Crons shows both.

List and sidebar filters persist in origin-scoped browser storage and do not sync across linked instances. Search text is not saved; clicking X clears filters without clearing search text. Returning without URL filters restores saved filters.

## GitHub

![The GitHub page's Your PRs list, grouped by repository, with a stack of three pull requests showing review state, checks and labels](../../../../assets/screenshots/github.webp)

GitHub uses your `gh` login from [Connect GitHub](/docs/connect/github/) to list your open PRs, review requests and the Actions runs you triggered. All PRs covers every PR in your account and organizations. It shows the 100 most recently updated, drafts and approved ones included. Settings, GitHub scopes lists to all accounts, your account, or organizations. This setting is instance-local and does not restrict Visor's own `gh` calls.

| List            | Filters                                                                                     |
| --------------- | ------------------------------------------------------------------------------------------- |
| Your PRs        | Needs attention for changes requested, failing checks, or conflicts; Waiting; Ready; Drafts |
| Review requests | Ready to review; Needs work                                                                 |
| Actions runs    | Failed; Running; Passed                                                                     |

Multi-select pickers filter by repository across all lists, by label on PRs, and by workflow on runs. Your PRs and All PRs can combine open states with Merged and Closed, loading history only when chosen.

**Ready** means approved, passing checks, and mergeable; running checks, pending mergeability, or missing approvals count as **Waiting**, matching [Needs you](/docs/using/sidebar-and-needs-you/#handoffs-prs-and-reviews).

A **Deploy** tab appears when the `visor` CLI [offers deploys](/docs/settings/cli/#what-it-offers-visor). Pick environments and a tag with its apps, verify planned workflows, and confirm; production deploys ask twice. **Recent deploys** tracks started runs.

### Review and merge a PR

A PR page shows conversation, file diffs, and check logs. You can comment, add inline comments, submit a commenting, approving, or changes-requested review, or send an inline comment straight to a linked chat or [new side chat](/docs/using/code-review/#context-menus-and-ticket-diffs) with **Send now**. **Ask Visor** and **Guided review** open a [chat about the PR](/docs/using/code-review/#chat-about-a-pr).

- **Review threads.** Click **Resolve** or **Unresolve** in the conversation or diff. Outdated threads appear in the conversation only. In the iPhone app, you can also reply to a thread on the diff.
- **Viewed files.** The **Viewed** box on a file in the diff marks it viewed on GitHub, and folds it. GitHub clears the mark when the file changes again.
- **Merge.** Offers repository-allowed methods, confirms first, and checks the displayed head commit so newer pushes fail safely. Agents never merge.
- **Status.** Mark a draft ready, convert to draft, close while keeping the branch, or reopen if the branch still exists. Merged PRs cannot change.
- **Logs and images.** Job logs load per job via GitHub's REST API using an in-memory `gh` token that is never stored, keeping duplicate step names separate. Private images resolve server-side without passing credentials to downloads; unavailable images link to GitHub.

## Jira

![The Jira page's board, filterable by person, with To Do, In Progress, Code Review and a QA column that holds In QA and QA Passed](../../../../assets/screenshots/jira.webp)

Jira loads your board when `JIRA_API_TOKEN` is set, using the jira CLI site and login from [Connect Jira](/docs/connect/jira/). Click the board name beside **Jira** to switch boards, saved per device; see [Pick your board](/docs/connect/jira/#pick-your-board).

Columns follow Jira's order and may group several statuses; cards outside the first status show their status label. Move cards by dragging to valid workflow drop zones, using the `...` menu, or pressing Tab to the drag handle, Enter, Tab to a status, and Enter, with Esc to cancel.

Sub-tasks get their own cards labeled **Sub-task of** with a parent link when in a different column or when their parent is off the board. Otherwise the parent card counts them, such as **1 of 5 sub-tasks done**. Filtering by a parent key includes its sub-tasks.

Filter the board by people, including yourself or Unassigned, and by issue types, then narrow search results by status. Issue pages support Markdown comments with `@` mentions, and avatars proxy through the backend for same-origin policy.

Click the pencil icon to edit a description as Markdown with `@` mentions when Jira permits. Mentions, links, code, and attached images round-trip cleanly, and deleting an image removes it. Descriptions with unsupported Jira blocks like tables, panels, or file cards stay read-only with a link to Jira. Concurrent edits in Jira block overwrites.

## Link a chat

On a PR or issue, **Linked work** starts a linked chat or attaches existing ones via **+ Link**. You can select several, click `x` to remove one, and failed saves revert with an error. Issue chats run in any project or none, and one chat can link multiple issues and PRs.

Copy a ticket key or link from its Jira page, details panel, or sidebar menu, and a pull request number or link from its page or a linked chat's sidebar menu. Agents set links with `link` using `ticket` or `pull_request`, keeping the first ticket primary. Header edits notify the agent; see [linking a running chat](/docs/using/conversations/#link-a-running-chat).

## Read usage and cache metrics

The details panel's Session section reports API-priced cost, cached input share, cache misses where a response read back under half the prior prompt, and context size.

The Usage page reads provider limits, balances, spend, and banked Codex resets through `visor`, and charts what each provider and model spent over time from your chats; see [model settings](/docs/connect/models/#usage).

Visor polls signed-in providers roughly every 5 minutes in the background, backing off on errors and marking unrefreshed readings out of date. Pi refreshes its own logins, and Visor refreshes Claude Code's credentials file before expiry. On macOS, Visor reads Claude Code's Keychain login without refreshing or writing it; see [Usage](/docs/connect/models/#usage).
