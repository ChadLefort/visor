---
title: 'Git: changes, history and the graph'
description: Stage and discard changes, read a checkout's history and graph, and move branches and commits from the Git panel in Code and in chats.
---

The Git panel inspects one checkout, either a Code directory, worktree, or chat repository. Visor's server reads Git and lays out the graph for the panel.

## Open it

- **In Code.** On screens wider than a phone, the toolbar branch button toggles the right panel and stores its state in the URL.
- **In a chat.** Click **Git** in the toolbar or press `Mod+G` to open the panel beside the transcript, or as a window on narrow screens, replacing View diff.

The panel has **Changes** and **History** tabs. The top branch row shows ahead and behind counts and opens upstream and default-branch status with **Pull**, **Push**, and **Rebase onto main**.

## Changes

Changes lists **Staged** and **Unstaged** files as a tree or flat list, saved per device.

- Hover a list row, or right-click or use the action button in the tree, to **Stage**, **Unstage**, **Discard**, or **Open** a file, directory, or section.
- In Code, click a file to open its diff tab with **Stage hunk**, **Unstage hunk**, **Discard**, and an unstaged/staged toggle. In a chat, a file opens the scrolling diff of every changed file.

Staging and unstaging run at once. Discarding asks first and moves untracked files to Trash.

A commit box stays pinned at the bottom of Changes, with multi-line Vim motions. Its sparkle button drafts a message from the staged diff with the model you pick, which Visor saves as `gitCommitModel`. **Commit** (`Mod+Enter`) commits directly. **Ask Visor** hands committing to the checkout's chat, or starts one for Code. The `...` menu holds **Pull**, **Push**, **Rebase onto main**, and **Discard all changes**. On iPhone, the Changes bar offers both **Commit** (with the same message generator and model picker) and **Ask Visor to commit**.

Chat panels also include read-only **Against main** and **Against base** views, keeping review comments, viewed files, and **Send review to Visor**.

### When an operation stops

When a rebase, merge, or cherry-pick hits conflicts, Changes lists conflicted files with **Continue**, disabled until resolved, **Abort**, and **Ask Visor to resolve**.

Rebasing or rewriting commits with modified tracked files offers **Stash, rebase, restore**. If restoring conflicts, the files show as conflicted, the stash stays in Git's stash list, and the toast offers **Undo**.

## History and the graph

History graphs the current branch, its upstream, and the default branch with branch, remote, tag, and HEAD labels. Clicking a commit opens its tab with subject, **Copy SHA**, line counts, file tree, and diffs. Click the subject for the full message, author, and date.

**Full graph** opens the **Graph** tab for every branch:

- **Search.** Matches SHA of 4+ characters, message, or author name or email. Highlights and counts matches without hiding rows; up/down arrows step through them, loading more history as needed, and Enter opens the selected commit.
- **Branch picker.** Searches Current, Local, Remote, and Tags. Checking one focuses it in the leftmost lanes and fades the rest; branch labels also offer **Focus** and **Unfocus**.
- **Author picker.** Lists committers with counts and fades other authors.
- **Remotes.** Shows or hides remote branches.

Active focus and author chips appear below the toolbar with **Hide others**. Hiding other authors switches to a lane-free list, newest first. On iPhone, History has the same search, an **Authors** sheet, and **Focus** in branch and commit long-press menus.

Lists load 200 commits at a time and render only visible rows. If a repo lacks a commit-graph, Visor builds one in the background, at most once a day per repo and one at a time. Extra lanes merge into the last lane with a count.

With Vim on, `j` and `k` navigate commits and files, Enter opens one, and the menu key opens the row menu.

## Drag and drop

Drag a branch label or commit onto a highlighted target to open its action menu and inline server preview with **Confirm** and **Cancel**, or press Esc to cancel. With the keyboard, arrow to a branch label, press Enter to pick it up, Tab to a target, and press Enter to drop.

| Drag                        | Onto                   | Offers                                                     |
| --------------------------- | ---------------------- | ---------------------------------------------------------- |
| A branch label              | Another branch label   | Merge, Fast-forward, or Rebase onto for checked-out branch |
| A commit                    | A branch label         | Cherry-pick                                                |
| A checked-out branch commit | Above or below another | Reorder                                                    |
| A checked-out branch commit | Another of its commits | Squash or Fix up                                           |
| A branch label              | A remote branch label  | Push to that remote                                        |

## Menus

Right-click a commit, long-press on phone, or press the menu key with Vim for its menu. You can open the commit, check it out, start a branch, merge, rebase onto it, cherry-pick or revert. You can also reset to it, soft, mixed or hard, or copy its SHA. A branch label's menu checks it out, starts a branch, focuses, merges, rebases, pushes, or deletes it.

Each action previews inline first. Hard reset previews list uncommitted changes Undo cannot restore.

## Confirm and undo

Every action except staging, unstaging, and committing previews the server summary first, showing what moves, what could be lost, and where it stops, plus alternatives when blocked.

Visor asks before acting when an agent is working in the checkout. Actions that rewrite or move history show **Undo** in their toast.
