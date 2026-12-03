---
name: pr-description
description: Write a short pull request description that says what changed and why, and request reviewers or move the ticket only when asked. Use it whenever you open a PR, mark a draft ready, or write, rewrite or review a PR description.
---

# Write a pull request description

A good description tells a busy reviewer what the PR does and why it matters, in a few bullets. People skim descriptions and skip long ones, so keep it short.

A project or team may keep an add-on skill with its own rules for this one. When the workflow or the owner names one, read it too and follow its rules on top of these.

## Steps

1. Read the commits, the diff, and the linked ticket or issue if the task has one.
2. Work out the problem the PR solves, who notices the change and what a reviewer must know before approving.
3. Write the title and the bullets by the rules below.
4. Cut anything a reviewer would learn from the code, unless it needs extra scrutiny.
5. Open or update the PR. Request reviewers only as the "Reviewers" section says.
6. If you were asked to move the ticket, do it once the PR is up, as "The ticket" section says.
7. Confirm the PR with `gh pr view` and report what you did.

Change GitHub only when the task is to open or update the PR. A request to draft or review a description gets a reply in the conversation. Reply with the description alone unless the user asks for commentary, alternatives or screenshot steps. Never merge or close the PR.

## What goes in

Include:

- The problem the PR solves or the feature it adds.
- The effect on users or the system.
- Context the reviewer needs, such as related issues, dependencies or breaking changes.
- Code that deserves a careful look, stated as a fact about the code.

Leave out:

- Commit summaries, diff narration and line-by-line changes.
- The implementation approach, design patterns and obvious refactoring. Mention an implementation detail only when it explains behavior, a tradeoff, an edge case, a security concern or an architectural decision.
- Function names and file paths, unless there's a reason to point a reviewer at them.
- Testing or validation sections, commands and pass counts, unless the user asks for them.
- Open questions, pending product or design decisions, requests for direction and anything phrased as a question to the reader. Raise those with the user instead.

State facts. Don't invent impact, issue references, risks or review callouts. If you're missing context you need, ask the user.

## Format

- Write the title as one plain line that says what the PR does. Follow the repository's or the add-on skill's title convention when there is one.
- Write the body as a flat list of 3 to 6 bullets. Go past 6 only for a large PR, and merge or cut bullets before adding more.
- Give each distinct change, outcome, dependency, breaking change or review callout its own bullet, with its purpose or impact in the same bullet.
- Make each bullet clear on its own, so the reviewer doesn't have to read the code to see why it's there.
- Keep each bullet to one sentence, two at most. A bullet that needs more is carrying detail the code already shows.
- Fold closely related details into one bullet. Nest bullets only when that makes a complex point easier to read.
- Add no headings, `## Summary` included, unless the user asks for them.

A good body:

```markdown
- Saved filters now survive a page reload, so people stop rebuilding the same view every morning.
- Filters live in the URL instead of component state, which also makes a filtered view shareable as a link.
- Bookmarks saved before this change still open the default view.
- The one-time rewrite of stored filters in `settings/store.ts` runs on first load and deserves a careful look.
```

A weak one narrates the diff:

```markdown
- Updated `FilterBar.tsx` and `useFilters.ts` and refactored the filter hooks.
- Added tests, 42 passing.
```

## Write plainly

These rules apply to the title and every bullet.

- Write short sentences in the active voice, one idea per sentence.
- Use plain words. Skip inflated ones such as "Additionally", "crucial", "delve", "leverage", "robust" and "seamless".
- Say the point directly instead of writing "not just X but Y".
- List as many items as the facts call for. Don't pad a list to three.
- Use a colon only before a list or an example, never to join two clauses.
- Use straight quotes and no em or en dashes. A comma or a period works in place of a dash.
- Don't open a bullet with a bold label and a colon that only restate the bullet.
- Use sentence case in any heading the user asks for.

## Reviewers

Request reviewers only when the user, an add-on skill or the repository asks for them, for example through a `CODEOWNERS` file. Never guess a reviewer, and don't add assignees in their place.

- When the PR should be a draft, open it with `gh pr create --draft` and request no reviewers.
- When you only edit a description, leave reviewer requests alone.
- Request reviewers with `--reviewer <handle>` on `gh pr create`, or with `gh pr edit <pr> --add-reviewer <login>` on an open PR.
- Mark a draft ready with `gh pr ready <pr>` only when asked.
- After you open a PR or mark a draft ready, run `gh pr view <pr> --json isDraft,reviewRequests`. Report any reviewer request that failed.

## The ticket

Not every task has a ticket. In Visor, the task's first message says whether it's a Jira ticket ("You are working on Jira ticket KEY"). A local task or a chat has none to move, even when its key looks like one, so skip this section for those. When a ticket is linked, leave it alone unless the user, the workflow or an add-on skill says to move it. Never comment on it. Don't change it at all when you only edit a description.

To hand it off:

1. Open the PR first. The ticket moves only once the PR is up.
2. Check every acceptance criterion against the change and its validation evidence. Green CI or an open PR alone doesn't prove them. If a criterion isn't met, leave the ticket where it is and tell the user.
3. Move the ticket to the status you were given, the way its tracker does. For a Jira ticket, run `jira issue move KEY "Status"` with no other flags. Its `--comment` flag posts a comment, and `--assignee` and `--resolution` change other fields.

## Screenshots

When the user asks for a screenshot, attach it with GitHub CLI's `--attach` flag. GitHub CLI uploads each attached file and rewrites its local Markdown reference in the body to the uploaded URL. Attaching needs push access to the repository.

- Put the image references, with useful alt text, at the very top of the body. Follow them with a blank line, then the description. Add no screenshot heading or section unless the user asks for one.
- Use absolute image paths, and quote them.
- Name the repository with `--repo owner/repo` instead of relying on the current directory.
- Pass the body with `--body-file`, never inline `--body`, so multiline text and special characters survive.
- For several images, put all the references together at the top and repeat `--attach` once per file.

For a new PR, write the body file with the reference first:

```markdown
![The filter bar after a reload, still showing saved filters](/absolute/path/to/screenshot.png)

- The description starts here.
```

```bash
gh pr create \
  --repo owner/repo \
  --title "Pull request title" \
  --body-file /absolute/path/to/body.md \
  --attach "/absolute/path/to/screenshot.png"
```

For an open PR, keep its body and put the reference first. In one code mode script, read the current body, write a body file with the image reference, a blank line and then the old body, and pass that file to `gh pr edit`:

```bash
gh pr view <pr> --repo owner/repo --json body -q .body
gh pr edit <pr> --repo owner/repo \
  --body-file /absolute/path/to/body.md \
  --attach "/absolute/path/to/screenshot.png"
```

Then check the result:

- Run `gh pr view <pr> --repo owner/repo --json body -q .body`. Every local path should now be an uploaded URL. Never leave a local path in the final body.
- GitHub CLI appends any attached image the body doesn't reference to the end of the body.
- If an upload fails, GitHub CLI still creates or updates the PR with the files that worked and exits non-zero. Look for the PR before you retry, so you don't open a second one.
- In a private repository, attachments render only for viewers with access. An anonymous 404 or 403 is expected.
