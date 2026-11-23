---
title: 'Git: changes, history and the graph'
description: Stage and discard changes, read a checkout's history and graph, and move branches and commits from the Git panel in Code and in chats.
---

The Git panel shows one checkout, either a Code folder or the worktree or repository a chat works in. Visor's server reads Git and lays out the graph, and the panel draws what it sends.

## Open it

In Code on a wider screen than a phone's, the branch button in the toolbar shows or hides the panel on the right. The address keeps it, so a link to Code opens with Git showing.

In a chat with a repository, the **Git** button in the conversation's toolbar, or Mod+G, shows the panel beside the transcript. A narrow window opens Git as a window instead. It took the place of View diff.

The panel has two tabs, **Changes** and **History**. The branch row at the top shows how far the branch is ahead of and behind its upstream. Pick it to see where the branch stands against its upstream and the default branch, with **Pull**, **Push** and **Rebase onto main**.

## Changes

Changes lists **Staged** and **Unstaged** files as a tree, or as one row per file with the list button. The choice is saved on this device.

- In the list, hovering a file shows **Stage** or **Unstage**, **Discard** and **Open**.
- In the tree, a row's action button or a right-click opens the same choices for that file, a folder or a whole side.
- Picking a file opens its diff in a tab, each hunk with **Stage hunk** or **Unstage hunk** and **Discard**. The tab switches between the unstaged and staged diffs.

Staging and unstaging run at once. Discarding asks first and says what would be lost. A new file Git has never seen goes to the Trash, so you can put it back from there.

**Ask Visor to commit** messages the chat working in the checkout, or starts one for a Code folder. The **⋯** menu has **Commit staged files**, which opens a message field, plus **Pull**, **Push**, **Rebase onto main** and **Discard all changes**.

A chat's panel also compares **Against main** and **Against base**. Those lists are read-only; only the working tree stages. Its diffs keep review comments, viewed files and **Send review to Visor**.

### When an operation stops

If a rebase, merge or cherry-pick stops on conflicts, Changes shows the conflicted files with **Continue**, **Abort** and **Ask Visor to resolve**. Continue waits until no conflicts are left.

A rebase or a rewrite of the branch's commits won't start while tracked files have changes. Instead, its dialog offers **Stash, rebase, restore**, which stashes the changes, runs it and puts them back. If putting them back conflicts, the files show as conflicted, the stash stays in Git's stash list, and the toast still offers **Undo**.

## History and the graph

History shows the branch, its upstream and the default branch as a graph, with branch, remote, tag and HEAD labels on commits. Picking a commit opens it in a tab: its subject, **Copy SHA**, its line counts, a file tree and each file's diff. The subject opens the rest of the message, who wrote it and when. On a phone or a narrow pane it starts as one line, and it scrolls away with the diff.

**Full graph** opens the **Graph** tab with every branch. Choose branches to draw from the branch picker, which searches every branch the repository has. **Remotes** shows or hides remote branches. **Filter commits** searches messages.

Both lists fetch 200 commits at a time as you scroll and draw only the rows on screen. The first time either opens on a repository without a commit-graph, Visor writes one in the background, which makes later history reads faster. It writes at most one a day for each repository and one at a time, and the lists work as usual meanwhile. When a graph has more lines than the panel has lanes for, the extra lines share the last lane, and its row shows how many.

With Vim on, `j` and `k` move through commits and files, Enter opens one, and the menu key opens a row's menu.

## Drag and drop

With a mouse or trackpad:

| Drag                                    | Onto                   | Offers                                                            |
| --------------------------------------- | ---------------------- | ----------------------------------------------------------------- |
| A branch label                          | Another branch label   | Merge or Fast-forward, and Rebase onto for the checked-out branch |
| A commit                                | A branch label         | Cherry-pick                                                       |
| One of the checked-out branch's commits | Above or below another | Reorder                                                           |
| One of the checked-out branch's commits | Another of its commits | Squash or Fix up                                                  |
| A branch label                          | A remote branch label  | Push to that remote                                               |

## Confirm and undo

Every action except staging, unstaging and committing shows the server's summary first, such as "Rebase TEST-431 (3 commits) onto main", with what it carries, what it would lose and where it would stop. When an action can't run, like a pull whose branches have both moved on, the dialog offers the server's alternatives instead.

If an agent is working in the checkout, Visor asks before running anyway. An action that moves history shows **Undo** in its toast.
