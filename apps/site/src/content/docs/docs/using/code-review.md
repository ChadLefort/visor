---
title: 'Code: comments and changes'
description: Comment on code, chat about a pull request, and review changes against HEAD and from disk.
---

## Attach code to the next message

Yanking copies to the system clipboard and queues a chip above the composer for a chat in that directory, attaching path, lines, and code to the next message.

Use `gs` with a motion, text object, or selection, such as `gsaf` or `gss` for a line, to queue the same context without changing the clipboard or registers.

## Comment on code

Hover a line number and click `+`, or drag across lines, to open a comment box. On touch screens, drag down the line numbers; dragging elsewhere scrolls. Vim users can run `gC` with a motion or selection, or `:comment`. In the Mac app, selecting text also shows a bar with **Comment**, **Explain**, **Fix** and **Definition**.

For a whole-file comment sending path and note only, use the status-line button in the web app, **Comment on this file** in the open tab's right-click menu in the Mac app, `gCag`, or `:%comment`. `:comment why?` queues a comment chip for your next message without opening the box, while `:ask why?` sends immediately.

The box opens under the lines you picked. In the Mac app, pick a chat or **A new chat** beside **Send to**, then press **Send** or ⌘↩ to send it at once. If it can't be sent, the box stays open with what you wrote. In the web app the box offers:

- **Add to next message.** Leaves a chip for the next message in this directory, surviving reloads and tracking edits to its lines.
- **Send now.** Sends to the chosen chat. Worktrees target their ticket; the picker lists the last open chat first, finished chats last, then **New side chat**.
- **New side chat.** Starts a directory chat with the comment and opens it in a [side chat](/docs/using/conversations/#ask-on-the-side) drawer.

In the web app, press Space `a s` or click **Side chats** in the toolbar to reopen a closed side chat; the button hides when none exist. File and diff comments send together as one review, with composer text as the note, followed by plain yanks.

### Threads and agent comments

Sent comments stay as cards until dismissed and appear on matching lines in diffs. In the Mac app, **Comments** in the toolbar lists them, and picking one goes to its line. Agents can resolve a card with a short reason, dimming it, or reply without resolving.

Agents can leave up to 30 comments per chat on indexed files. These carry the Visor mark, show in files and diffs, and survive restarts.

In the web app, **Reply** queues a chip or sends via **Send now**. In the Mac app a reply sends at once. **Resolve** and **Dismiss** apply immediately, reverting with a toast if refused. These actions do not edit files, so they work in Research and Branch; projectless chats omit them.

### Ask for an explanation or fix

Press Space `a e` for **Explain this** or Space `a f` for **Fix this**, or pick them from the context menu or the web app's palette. They send the selection or cursor word to the directory's chat. If it has none, they open the comment box with the question filled in. Both work in read-only mode.

`:ask why is this slow?` sends the current or selected lines plus queued items, displaying the destination as you type. `:ask` alone opens the box.

### Context menus and ticket diffs

Right-click for **Comment on this line** (or the lines you selected), **Explain this**, **Fix this**, language and Git actions, cut/copy/paste, and **Copy path and line**. The web app's menu also has **Comment on this file** and **Add to next message**. Clicking inside a selection acts on it, and clicking a line number shows line actions only. Copy does not queue a chip.

Ticket diffs share the same comment box. In the web app it has **Add to next message** and **Send now**. In the Mac app it has **Add to review**, which keeps the comment for **Send review**, and **Send**. While a stage waits for your review in the Mac app, comments on its changes send one at a time. **Send review to Visor** sends the waiting comments with an optional overall note.
GitHub PR diffs keep a separate GitHub review draft, which is where the Mac and iPhone apps save every comment. In the web app, **Send now** sends only that comment, with its lines and PR link, to a linked chat or **New side chat** without adding it to the GitHub review. A new side chat links to the PR and starts in the matching project when unique.

## Chat about a PR

![A pull request's page with Ask Visor and Review in its header, its description, comments and a review thread, and its reviewers, labels and stack beside them](../../../../assets/screenshots/review.webp)

**Ask Visor** on a PR page reopens the latest linked chat or starts a new one in the unique matching project for a short overview. The web app opens it as a [side chat](/docs/using/conversations/#ask-on-the-side), and the Mac and iPhone apps as a full conversation. Any chat started from a PR links immediately; the Jira ticket from its branch or title links once GitHub answers.

**Guided review** on the Files tab starts a chat walking through high-risk changes first, linking directly to each diff line. In the web app it is a side chat, and its drawer stays open while you follow the links. Clicking again reopens the existing guided review.

Both chats receive hidden background context with the PR's title, description, branches, diff start, and top risk files. Visor ranks migrations, schema, and public API first, then 6-month checkout churn, then size, skipping lockfiles, snapshots, and generated files. Nothing is tracked, gated, or posted to GitHub.

## Inspect changes against HEAD

Gutter marks show lines added, changed, or removed since HEAD, updating on open, save, disk change, and commit. Untracked, binary, or >2 MB committed files show no marks. Git reads only indexed committed content; repository filters and `textconv` never run.

| Key                        | Action                                                            |
| -------------------------- | ----------------------------------------------------------------- |
| `]h` / `[h`                | Next / previous change, wrapping and recording a jump             |
| Space `g h p`, Space `g d` | Show HEAD version of change                                       |
| Space `g h r`              | Restore HEAD lines as unsaved edit; `u` undoes; read-only refuses |
| Space `g B`                | Show commit, author, date, and subject for line in HEAD           |
| Space `g D`                | Open file in ticket/chat diff                                     |

## Review changes from disk

Open files stream changed indexed paths while visible; clean files follow disk updates and keep their cursor.

Changes since your last view show inline with old lines above, Accept and Reject per hunk, and Accept all / Reject all in the top bar. The bar names the active chat when exactly one runs in the directory, else Changed on disk.

| Key                 | Action                         |
| ------------------- | ------------------------------ |
| `]r` / `[r`         | Next / previous disk change    |
| Space `a a` / `a r` | Accept / reject current change |
| Space `a A` / `a R` | Accept / reject all            |

Visor keeps last-viewed text per file and device across reloads until accepted, excluding your own saves. Read-only mode hides Reject.

Reject writes old lines back via revision checks against saved text, keeping unsaved edits and newer disk changes intact. It is not an undo step, and stale rejections report a conflict.

### Deleted files

Files deleted with pending disk changes or unsaved edits stay open as Deleted on disk. **Restore** or saving recreates them; **Close** drops them.

### Resolve a save conflict

Unsaved files stop following disk updates. Saving prompts to **Overwrite**, **Reload**, or **Compare**.

Compare places disk lines above each difference so you can keep yours or take disk changes individually or all at once. The merged buffer stays unsaved, and `u` undoes it until you save.
