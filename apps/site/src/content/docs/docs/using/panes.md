---
title: Panes and tabs
description: Split the Mac app's window, move panes and tabs around, give a pane its own window and get closed ones back.
---

![The Mac app's window split in two, with a ticket's conversation on the left, the page it's changing in the browser on the right, and two tabs at the top](../../../../media/app/pick-one-dark.webp)

The Mac app's window splits into panes, and each pane holds a chat, a terminal, the browser or any other page. You can open, move, resize and close panes with the keyboard or the mouse. Press ⌘N to open a pane on the right, or ⌘⇧N to open one below. ⌘T opens a new tab. This page is about the Mac app. The web app splits only its [Code view](/docs/using/code/#split-panes).

## Open a pane

1. Click **New pane** (**+**) at the top right, or press ⌘N.
2. Pick what goes in it. Press the number on a tile, or type to search your chats, tickets, projects, Jira and GitHub.
3. Press Return. Esc cancels the split.

The tiles are **New chat**, **Terminal**, **Work**, **Todos**, **Calendar**, **Jira**, **Code**, **Browser**, **Simulator**, **GitHub** and **Servers**. Below them are your recent pages, your [Rex](/docs/using/conversations/#rex) windows, and **Detached terminals** when a shell is running without a pane.

You can also drag things in. Take a chat from the sidebar, a page from the rail, a file or a Jira card, and drop it on the edge of a pane to split it. Drop it in the middle to replace what's there.

To put something else in a pane, press ⌥⌘R or click **Change content** in its header. You can ask Visor to arrange the window too, such as "open the terminal below this chat".

## Shortcuts

All of them are in the **Panes** and **Window** menus, and you can change them in **Settings, Keyboard**.

| Key                     | Action                                       |
| ----------------------- | -------------------------------------------- |
| ⌘N / ⌘⇧N                | Split right / split down                     |
| ⌘D                      | Close the pane                               |
| ⌘⇧T                     | Reopen the last closed pane                  |
| ⌘[ / ⌘]                 | Previous / next pane                         |
| ⌥⌘ and an arrow         | Go to the pane on that side                  |
| ⌥⇧⌘ and an arrow        | Move the pane that way                       |
| ⌃⌘ and an arrow         | Move the pane's edge. Add ⇧ for bigger steps |
| ⌃⌘=                     | Even out the panes                           |
| ⇧⌘Return                | Maximize the pane, or restore it             |
| ⌥⌘Return                | Move the pane to its own window, or back     |
| ⌥⌘R                     | Change what the pane shows                   |
| ⌥⌘[ / ⌥⌘]               | Back / forward in the pane                   |
| `` ` ``                 | Open the pane map                            |
| ⌘T                      | New tab                                      |
| ⌘1 to ⌘8, ⌘9            | Go to that tab, or the last one              |
| ⇧⌘[ / ⇧⌘], ⌃⇧Tab / ⌃Tab | Previous / next tab                          |

With one pane and one tab, ⌘1 to ⌘9 open pages in the rail, and ⌘[ and ⌘] go back and forward. With Vim mode on, Ctrl+H/J/K/L also move between panes and the sidebar.

## Move and resize

- **Move.** Drag a pane by its header to another pane's edge. Drop it in the middle of another pane to swap the two.
- **Resize.** Drag the divider between two panes. Double-click it to make them equal, or hold ⌥ and double-click to even out every pane.
- **Maximize.** Double-click a pane's header. Do it again to bring the others back.
- **Go back.** Swipe with two fingers on the trackpad to go back or forward in a pane. In the browser, the swipe goes through the page's own history first, and in the editor through the files you had open.

## Tabs

Each tab has its own panes. Double-click a tab to rename it, and drag tabs to reorder them. Right-click one for **Duplicate**, **Close tab** and **Close other tabs**.

To move a pane to another tab, drag its header onto the tab, or right-click the header and choose **Move to tab**.

## Give a pane its own window

Press ⌥⌘Return, or drag the pane's header out of the window. To bring it back, press ⌥⌘Return again or drag the window over the main one. Closing the window closes the pane.

## The pane map

Press `` ` `` to see every pane in the tab at once, with the panes in their own windows below. In a text box or a terminal that key types a character, so click the pane count at the top right instead.

In the map, press a pane's number to go to it. The arrow keys, or `h`, `j`, `k` and `l`, pick a pane, and Return goes to it. The other keys act on the picked pane:

| Key       | Action                          |
| --------- | ------------------------------- |
| `n` / `N` | Split right / split down        |
| `d`       | Close                           |
| `m`       | Maximize                        |
| `f`       | Move to its own window, or back |
| `r`       | Change content                  |
| `w`       | New tab                         |
| Esc       | Close the map                   |

## Closed panes and restarts

⌘⇧T brings back the last 10 panes you closed, until you quit Visor. A terminal comes back with its shell and what was on the screen. If a program is running in it, Visor asks **Close and end** first, and closing ends it for good.

When you open Visor again, your tabs, panes and separate windows are where you left them. Terminals reconnect to their shells. Visor ends a shell that has been idle without a window for an hour, and its pane then starts a new one in the same directory.

## Limits

- 9 panes in a tab, 9 tabs, and 6 panes in their own windows.
- A pane is at least 320 by 200 points, so a small window fits fewer.
- 16 terminals open at once, not counting Rex.
