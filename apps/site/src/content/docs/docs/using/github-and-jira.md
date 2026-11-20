---
title: GitHub, Jira and usage
description: Filter pull requests and runs, review and merge, read the Jira board, link chats and read usage.
---

## Addresses and saved filters

Each view has its own address: `/chat`, `/projects`, `/development`, `/todos`, `/code`, `/github`, `/jira`, `/bot`, `/usage` and `/settings`. A chat or ticket follows the view, such as `/development/PROJ-123`.

Search parameters preserve layout, including collapsed sidebars and terminals, plus filters on GitHub, Jira and Crons. Links and Back keep these choices. A filter with one choice reads plainly in the link, such as `?show=ready`. Several become a list.

Filter menus take several choices and stay open while you pick them. Choices in one menu show anything any of them match, and separate menus narrow each other. Where a menu mixes kinds, like a sidebar's statuses and sources, each kind sits in its own section and narrows the others. Working and Jira shows working Jira tickets, while Jira and Crons shows both. A menu button names one or two choices or says how many, and a sidebar's filter icon shows a count.

Visor also keeps list and sidebar filter preferences across reloads, in browser storage scoped to the instance's origin. Linked instances do not share them. Search text is separate and isn't saved as a filter preference. The X beside an active filter clears all its choices, not search text.

Returning without filters in the URL, such as through a breadcrumb or sidebar, restores the page's previous filters. Sidebar lists keep their own choices while the app is open.

## GitHub

![The GitHub page's Your PRs list, grouped by repository, with a stack of three pull requests showing review state, checks and labels](../../../../assets/screenshots/github.webp)

GitHub uses your `gh` login, set up in [Connect GitHub](/docs/connect/github/), to list open PRs, review requests and Actions runs you triggered. Settings, GitHub chooses all accounts, only your own account or only your organizations. This is instance-local, so you can separate work and personal views. It does not restrict Visor's own `gh` calls.

| List            | Filters                                                                                    |
| --------------- | ------------------------------------------------------------------------------------------ |
| Your PRs        | Needs attention for changes requested, failing checks or conflicts; Waiting; Ready; Drafts |
| Review requests | Ready to review; Needs work                                                                |
| Actions runs    | Failed; Running; Passed                                                                    |

Repository pickers narrow each list. PRs also have a label picker and runs a workflow picker. Each takes several choices.

Your PRs and All PRs combine open states with Merged and Closed, such as Needs attention and Merged. Visor reads each history state from GitHub only once you choose it.

Ready means approved, passing checks and mergeable. Checks still running, a merge state GitHub hasn't worked out yet or a missing approval counts as Waiting. [Needs you](/docs/using/sidebar-and-needs-you/#handoffs-prs-and-reviews) uses the same rule.

A Deploy tab joins the lists when Visor's `visor` CLI [offers deploys](/docs/settings/cli/#what-it-offers-visor). `visor` names the apps, the environments and which of them are production. Pick the environments and a tag with its apps, check the workflows it plans, and confirm. Production deploys ask again. Recent deploys follows each run it started.

### Review and merge a PR

A PR page shows its conversation, changed files in the diff viewer and checks with logs. You can comment, attach inline comments to selected lines and submit a commenting, approving or changes-requested review. An inline comment can instead go straight to a linked conversation or a [new side chat](/docs/using/code-review/#context-menus-and-ticket-diffs) with Send now. **Ask Visor** and **Guided review** open a [chat about the PR](/docs/using/code-review/#chat-about-a-pr) beside it.

**Resolve** resolves an open review thread on GitHub. The button is on the thread's card in the conversation and under the thread in the diff. Outdated threads appear only in the conversation, because the lines they were left on have moved.

The Merge section offers the methods the repository allows and asks for confirmation. It merges the head commit the page showed. A newer push makes it fail instead of merging unseen code. Agents never merge.

The status button under a PR's title marks a draft ready for review, converts it back to a draft or closes it. On a closed PR it reopens it, still a draft if it was one. Closing leaves the branch in place, and GitHub won't reopen a PR whose branch was deleted. A merged PR's status can't change.

Job logs come one job at a time through GitHub's REST API. The `gh` login token stays in memory and is never stored. Each step shows its own lines, even when neighbouring steps share a name.

Descriptions, comments and review threads can show GitHub image attachments. Private images resolve through GitHub's rendered content. Signed URLs stay on the backend, and image downloads receive no GitHub credentials. An unavailable image links to the PR on GitHub.

## Jira

![The Jira page's board, filterable by person, with To Do, In Progress, Code Review and a QA column that holds In QA and QA Passed](../../../../assets/screenshots/jira.webp)

Jira shows your team's board only when `JIRA_API_TOKEN` is set. It uses Jira's REST API with the jira CLI's site and login. See [Connect Jira](/docs/connect/jira/) to set it up. The board's name beside **Jira** switches to another board, which this device then remembers. See [Pick your board](/docs/connect/jira/#pick-your-board).

The board shows Jira's columns in Jira's order, each as one stack of cards. A column can hold several statuses, as QA holds In QA and QA Passed. A card in any status but the column's first names its status. To move a card, drag it. While you drag, each column splits into a zone per status the card's workflow can move it to, and a column it can't reach takes no drop. The card's **…** menu offers the same statuses, and so does the keyboard: Tab to the card's drag handle, press Enter, Tab to a status and press Enter to drop it, or Esc to put it back.

A sub-task gets a card of its own once it's in a different column from its parent, or its parent isn't on the board. That card shows **Sub-task of** and the parent's key, which opens the parent. One in its parent's column stays off the board, and the parent's card counts its sub-tasks, like **1 of 5 sub-tasks done**. Filtering the board by a parent's key shows its sub-tasks too.

Filter the board to people, including yourself or Unassigned, and to issue types, choosing several of either. Then narrow search results by one or more statuses. An issue page accepts Markdown comments with `@` mentions that notify people through Jira. Avatars load through Visor's backend to keep the page's same-origin image policy.

The pencil on an issue's description edits it as Markdown, with `@` mentions, when Jira lets you edit it. Mentions, links and code keep their meaning when you save. Images attached to the issue show in the description and save back to Jira as they were. Deleting one in Markdown removes it. A description with something Markdown can't hold, like a table, a panel or a file shown as a card, stays as it is: the pencil says what Visor would lose and links to the issue in Jira. If someone changes the description in Jira while you edit, saving says so instead of overwriting their change.

## Link a chat

From a PR or issue, **Linked work** starts a linked chat, or links existing ones from **+ Link**, which stays open so you can tick several. A link shows at once, and each one you added has an × to remove it. If Visor can't save a change, it undoes it and says why. An issue chat can start without a project or in any project. A chat can link several issues, like a ticket and its sub-tasks, and several pull requests, so any chat can be linked here.

Copy a ticket key or Jira link from its Jira page, details panel or sidebar menu. Agents can set the same associations with `link`, using kind `ticket` or `pull_request`. A ticket an agent links joins the chat's tickets, and the first one stays its primary. In a chat you set them from its header, and the agent reads a note about each change. See [linking a running chat](/docs/using/conversations/#link-a-running-chat).

## Read usage and cache metrics

The details panel's Session section shows cost at API prices, cached share of sent content, cache misses and context. A cache miss is a response that read back less than half of the preceding prompt.

Usage shows provider-account limits, balances and spend, and banked Codex resets, including when the next expires. Visor reads them through its own `visor`. See [model settings](/docs/connect/models/) for cache duration and fast mode.

Visor reads each signed-in provider again about every five minutes, whether or not Usage is open, and less often after failures. A reading that couldn't be refreshed stays in view, marked out of date. Pi refreshes its own sign-ins and Visor refreshes Claude Code's credentials file before they expire, so you don't have to open either app first. One that can't be refreshed asks you to sign in again. On a Mac, Visor reads Claude Code's Keychain login and never refreshes or writes it. See [Usage](/docs/connect/models/#usage) for which providers it reads.
