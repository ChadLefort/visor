---
name: pr-description
description: Write concise pull request descriptions, and request reviewers and hand off the ticket only as asked. Use when creating a PR, marking a draft ready for review, or drafting, rewriting, reviewing, or summarizing a PR description.
---

# Write a pull request description

Write a clear, concise description that helps busy reviewers understand what the pull request accomplishes without overwhelming them.

A project or team may keep an add-on skill with its own rules for this one. When the workflow or the owner names one, read it too and follow its rules on top of these.

## Workflow

1. Identify the problem or feature, its user-facing or system-level impact, and the context reviewers need.
2. Identify breaking changes, dependencies, related issues, and areas that need careful review.
3. Draft an outcome-focused description. Do not summarize commits or narrate the diff.
4. Remove details reviewers can learn by reading the code unless those details need extra scrutiny.

Do not invent impact, issue references, risks, or review callouts. Ask for essential missing context.

State facts about the code. A PR description is not a place for open questions, product or design decisions awaiting input, or requests for direction. Raise those with the user, in Jira, or in a PR comment instead.

## Core principles

- Explain each meaningful change and why it matters to users, the system, or reviewers.
- Describe what the PR delivers rather than narrating commits or repeating the diff.
- Give enough context for each point to make sense without requiring the reviewer to infer its purpose from the code.
- Keep explanations direct and specific. Include implementation details only when they clarify behavior, tradeoffs, edge cases, security concerns, or architectural decisions.
- Respect the reviewer's time by grouping related changes and removing details that do not help with review.
- Keep it short. People skim PR descriptions and skip long ones.

## Include

- The problem being solved or feature being added
- The user-facing or system-level impact
- Key context, such as related issues, dependencies, or breaking changes
- Areas that need careful review, stated as facts about the code, when applicable

## Skip

- Line-by-line changes
- Implementation approaches or design patterns
- Obvious refactoring details
- Generic function names or file paths without a reason to highlight them
- Validation or testing sections, commands, and pass counts unless the user explicitly asks for them
- Open questions, product or design questions, and pending decisions
- Anything phrased as a question to the reader

## Reviewers

Request reviewers only as the user, an add-on skill or the repository asks, such as through its `CODEOWNERS` file. Don't guess reviewers or add assignees in their place.

- **Draft PR:** create it with `--draft` and request no reviewers.
- **Editing an existing description:** leave reviewer requests alone.
- After creating a PR or marking a draft ready, check the draft status and reviewer requests with `gh pr view --json isDraft,reviewRequests`, and report any request that failed.

## The ticket

Leave the linked ticket alone unless the user, the workflow or an add-on skill says to move it. When you do move it, first check every acceptance criterion against the change and its validation evidence; green CI or an open PR alone doesn't prove them. Never comment on the ticket, and don't change it when only editing a description.

## Screenshots

When the user asks for a screenshot, attach the image with GitHub CLI's native `--attach` flag and put its local Markdown reference at the very top of the PR description. GitHub CLI rewrites that reference to the uploaded URL. Follow it with a blank line and the description. Do not add a screenshot heading or section unless the user asks for one.

Resolve every image to an absolute path and quote it. Resolve the target repository explicitly instead of relying on the current directory. The authenticated user needs push access to attach files.

### Add an image when creating a PR

Put the local image reference at the top of the body file with useful alt text, then attach the same file:

```markdown
![Useful description of the screenshot](/absolute/path/to/screenshot.png)

- PR description starts here.
```

```bash
gh pr create \
  --repo owner/repo \
  --title "Pull request title" \
  --body-file /absolute/path/to/body.md \
  --attach "/absolute/path/to/screenshot.png"
```

### Add an image to an existing PR

Keep the existing PR body and put a local image reference first. Pass the updated body through standard input so multiline content and special characters stay intact:

```bash
IMAGE="/absolute/path/to/screenshot.png"
BODY="$(gh pr view <pr> --repo owner/repo --json body -q .body)"
printf '![Useful description of the screenshot](%s)\n\n%s\n' "$IMAGE" "$BODY" \
  | gh pr edit <pr> --repo owner/repo --body-file - --attach "$IMAGE"
```

For multiple images, add each local Markdown reference together at the top and repeat `--attach` once per file. Do not add a heading. Always use `--body-file`, not inline `--body`, when preserving or composing a multiline description.

GitHub CLI replaces each referenced local path with its uploaded URL. If an attached image is not referenced in the body, it is appended to the end instead. Never leave a local file path in the final PR body.

Verify that the local paths were replaced and the uploaded URLs are present:

```bash
gh pr view <pr> --repo owner/repo --json body -q .body
```

Attachments in private repositories render only for authorized viewers. An anonymous `404` or `403` is expected.

## Format

- Organize the description as a short, easy-to-scan list of bullet points.
- Use one bullet for each distinct change, outcome, dependency, breaking change, or review callout.
- Explain the purpose or impact in the same bullet instead of listing a change without context.
- Group closely related details into one bullet. Avoid nested bullets unless they make a complex point easier to read.
- Aim for 3 to 6 bullets. Go beyond that only for a genuinely large PR, and merge or cut bullets before adding more.
- Keep each bullet to one sentence, two at most. If a bullet needs more, it is carrying detail reviewers can get from the code.
- Do not add headings, including `## Summary`, unless the user explicitly requests them.
- Return only the PR description unless the user asks for commentary, alternatives, or screenshot instructions.
