---
title: 'Code: comments and changes'
description: Comment on code, chat about a pull request, and review changes against HEAD and from disk.
---

## Attach code to the next message

A yank copies to the system clipboard and queues a chip above the composer for a conversation in that folder. The next message includes its path, lines and code.

`gs` queues the same context without changing the clipboard or registers. Use a motion, text object or selection, such as `gsaf`, or `gss` for a line.

## Comment on code

Hover a line number for the plus button. Click it or drag across lines to open a comment box. On a touch screen, put a finger on a line number and drag it down the numbers; scrolling works anywhere else. Vim users can use `gC` with a motion or selection, or `:comment`.

For a whole-file comment, use the status-line button, `gCag` or `:%comment`. It sends the path and note, not the whole file's contents. `:comment why?` skips the box.

Choose how to send:

- **Add to next message** leaves the comment in place with a chip. It waits for whichever conversation in the folder sends next, survives reloads and follows its line through edits.
- **Send now** sends to the conversation the box names. A worktree targets its ticket. The picker lists the folder's chats, starting with the last open one and putting finished chats last, then **New side chat**.
- **New side chat**, the only choice with no conversation here, starts a chat in the folder with the comment and opens it in a [side chat](/docs/using/conversations/#ask-on-the-side) drawer beside the code.

The toolbar's **Side chats** button, or Space `a s`, brings a closed one back beside the code. It opens the folder's only chat or lists them newest first, and hides while the folder has none.

File and diff comments send together as one review. Composer text becomes the review note, followed by plain yanks.

### Threads and agent comments

A sent comment remains as a card naming its destination until dismissed. The agent can resolve it with a short reason, which dims the card, or reply without resolving it. Sent cards also appear on matching lines in that folder's diffs.

An agent can leave up to 30 comments per conversation on files Code lists. They carry the Visor mark, appear in files and diffs, and survive a conversation restart.

Reply queues a threaded comment as a chip or sends it with Send now. Resolve and Dismiss manage the card and take effect at once. If Visor refuses, the card comes back and a toast says why. None of these actions edits files, so they work in Research and Branch. Projectless chats do not have these tools.

### Ask for an explanation or fix

Space `a e` or **Explain this**, and Space `a f` or **Fix this**, send the selection or name under the cursor to the folder's conversation with its lines attached. The actions also appear in the context menu and palette. Answers arrive in the conversation.

If there is nowhere to send, the comment box offers a new side chat. Both actions remain available with editing off because the agent does the editing.

`:ask why is this slow?` sends a question with the current or selected lines and anything queued. It shows the destination while you type. `:ask` alone opens the box, as does an ask with no destination yet.

### Context menus and ticket diffs

Right-clicking offers comments, add-to-next-message, language actions, cut/copy/paste and copy path/line. The cursor moves to the click unless it is inside a selection, in which case the menu acts on that selection. Line numbers offer only line-related actions. Unlike a yank, Copy does not queue a chip.

Ticket diffs use the same comment box. Add to next message leaves chips. Send now sends them and other queued material to that ticket. **Send review to Visor** sends them with an overall note. Composer text becomes that note.

GitHub PR diffs keep a separate draft for the GitHub review. Their comment box also has Send now, which sends just that comment, with its lines and the PR's link, to a conversation linked to the PR or to a **New side chat**, without adding it to the review. A new side chat links to the PR and starts in the project with its repository, when there's exactly one. Either way the conversation opens in the side chat drawer.

## Chat about a PR

![A pull request's page with Ask Visor and Review in its header, its description, comments and a review thread, and its reviewers, labels and stack beside them](../../../../assets/screenshots/review.webp)

A PR page's **Ask Visor** opens a [side chat](/docs/using/conversations/#ask-on-the-side) about it. With a conversation already linked to the PR, it opens the latest one to carry on there. Otherwise it starts a chat linked to the PR, in the project with its repository when there's exactly one, asking for a short overview. Ask follow-ups in the drawer. Visor links any chat started from a PR, here or from its Linked work, to the PR as it starts. The Jira ticket its branch or title names follows a moment later, once GitHub answers, without holding up the chat. The agent reads it from its next request.

**Guided review**, on the PR's Files tab, starts a side chat whose first answer walks through the hot spots worth a human look, most important first. Each spot links to its file and line in the PR's diff. Clicking one opens the diff there and keeps the drawer open. Once the PR has a guided review, the button reopens it instead of starting another.

Both chats start with the PR's title, description, branches, the start of its diff and its riskiest changed files as background, which Visor reads but the chat doesn't show. Visor ranks those files from what it already has: migrations, schema and public API first, then how often each file changed in the last six months in your checkout of the repository, then size. Visor leaves out lockfiles, snapshots and generated files. The answer is the review. Nothing is tracked, gated or published to GitHub.

## Inspect changes against HEAD

A thin gutter bar marks lines added or changed since HEAD, and a short mark shows removed lines. As you type, the page compares against HEAD's text, which it fetches after the file opens and again after saves, disk changes or commits.

There are no marks if HEAD lacks the file or its committed version was binary or over 2 MB. Git requests only listed files and committed content. Repository config cannot run a filter or textconv through them.

| Key                          | Action                                                                                         |
| ---------------------------- | ---------------------------------------------------------------------------------------------- |
| `]h` / `[h`                  | Next / previous change, wrapping around and recording a jump                                   |
| Space `g h p` or Space `g d` | Show HEAD's version of the current change                                                      |
| Space `g h r`                | Restore HEAD's lines as a normal unsaved edit; `u` undoes it; refused in read-only mode        |
| Space `g B`                  | Show the commit, author, date and subject that last changed the line in HEAD                   |
| Space `g D`                  | Open the file in its ticket/chat diff; plain folders have no diff, so the status line explains |

## Review changes from disk

Open files receive a stream of changed paths for their folder. The stream only names listed files and closes while the page is hidden. A clean file follows disk changes while keeping its cursor.

Changes since your last view appear inline with old lines above them. Each has Accept and Reject, plus Accept all and Reject all in the top bar.

| Key                 | Action                         |
| ------------------- | ------------------------------ |
| `]r` / `[r`         | Next / previous disk change    |
| Space `a a` / `a r` | Accept / reject current change |
| Space `a A` / `a R` | Accept / reject all            |

Visor keeps the last-viewed text per file and device across reloads until you accept it. Your own saves do not count. With editing off, changes still appear but Reject is unavailable.

Reject writes old lines back through normal revision checks, based on saved text rather than your unsaved edits. Unsaved edits stay unsaved, and newer disk changes stay intact. A stale rejection reports the conflict and shows current contents. Reject is not an undo step.

The bar names a conversation when exactly one is running in the folder. Otherwise it says Changed on disk.

### Deleted files

A file deleted while it has pending disk changes or unsaved edits stays open as Deleted on disk. Restore writes it back, and Close lets it go. Saving recreates it too.

### Resolve a save conflict

If disk contents change while you have unsaved edits, Visor does not follow them. Saving stops and offers Overwrite, Reload or Compare.

Compare displays your text with disk lines above each difference. Keep yours or take disk contents for each difference or all of them. The result is merged but unsaved, and `u` restores your previous text. Nothing touches disk until you save.
