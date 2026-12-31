---
title: Panes and tabs
description: Split the window in the web app or the Mac app, move panes around and get closed ones back.
---

![The Mac app's window split in two, with a ticket's conversation on the left, the page it's changing in the browser on the right, and two tabs at the top](../../../../media/app/pick-one-dark.webp)

The window splits into panes in the web app and the Mac app, and each pane holds a chat, a terminal or any other page. [Tabs](#tabs) keep more sets of panes open. The Mac app's panes can also hold the browser or the simulator, and only the Mac app has [separate windows](#give-a-pane-its-own-window) and the [pane map](#the-pane-map). The iPhone app has [panes of its own](/docs/using/iphone/#panes).

## Open a pane

1. Click **New pane** (**+**) at the top right, or run **New pane** from the command palette. To pick the side yourself, press ⌘\ in the web app for a pane on the right or ⌥⌘\ for one below (Ctrl+\ and Ctrl+Alt+\ off a Mac). In the Mac app those are ⌘N and ⇧⌘N. Right-click the **+** for the same choices.
2. Pick what goes in it. Press the number on a tile, or type to search your chats, tickets, projects, Jira and GitHub.
3. Press Return. Esc cancels the split.

In the web app the tiles are **New chat**, **Terminal** and the pages in your rail, in its order. Below them are your [Rex windows](#rex-windows) if Rex is running, then your six most recent chats. In the Mac app they are **New chat**, **Terminal**, **Work**, **Todos**, **Calendar**, **Jira**, **Code**, **Browser**, **GitHub**, **Servers** and **Simulator**, without the ones you don't have or turned off. Both show the first ten, one for each number key. Type the name of anything after that, such as "simulator", to find it. Below those are your recent pages, your [Rex](/docs/using/conversations/#rex) windows, and **Detached terminals** when a shell is running without a pane.

You can also drag things in. Take a chat from the sidebar or a page from the rail, and drop it on the edge of a pane to split it. Drop it in the middle to replace what's there. The Mac app takes files and Jira cards too.

In the web app, you can also right-click a chat, ticket or scheduled job in the sidebar and choose **Open in new pane**. A click in the sidebar or the command palette opens in the pane you're in. If you're in a terminal, it opens in the last page pane you used, or beside the terminal when the tab has no page. In the Mac app, a click from a terminal goes to the tab that already shows that page, then to the last page pane in this tab, and otherwise opens a new tab. A chat, a ticket's conversation or Code shows in one pane at a time, so opening it again takes you to that pane.

To put something else in a pane, press ⌥⌘R (Ctrl+Alt+R off a Mac). In the web app you can also click **Change what's here** in its header. In the Mac app, open the **…** menu in its header and choose **Change content**. Split, maximize and move are there too. In the Mac app you can ask Visor to arrange the window, such as "open the terminal below this chat".

## Shortcuts

You can change them in **Settings, Keyboard**. The Mac app also lists them in its **Panes** and **Window** menus. Off a Mac, the web app's ⌘ is Ctrl, ⌥ is Alt, ⌃ is Ctrl and ⇧ is Shift, and in a terminal Ctrl+\ goes to the shell. If a key does nothing, your system or a window manager may have taken it, so pick another one there.

| Action                                   | Web app          | Mac app                 |
| ---------------------------------------- | ---------------- | ----------------------- |
| Split right / split down                 | ⌘\ / ⌥⌘\         | ⌘N / ⌘⇧N                |
| Close the pane                           | ⇧⌘D              | ⌘D                      |
| Reopen the last closed pane              | ⇧⌘U              | ⌘⇧T                     |
| Previous / next pane                     | none by default  | ⌘[ / ⌘]                 |
| Go to the pane on that side              | ⌃⌥ and an arrow  | ⌥⌘ and an arrow         |
| Move the pane that way                   | ⌃⌥⇧ and an arrow | ⌥⇧⌘ and an arrow        |
| Move the pane's edge (⇧ for bigger)      | none by default  | ⌃⌘ and an arrow         |
| Even out the panes                       | ⌃⌥=              | ⌃⌘=                     |
| Maximize the pane, or restore it         | ⇧⌘Return         | ⇧⌘Return                |
| Move the pane to its own window, or back | Mac only         | ⌥⌘Return                |
| Change what the pane shows               | ⌥⌘R              | ⌥⌘R                     |
| Back / forward in the pane               | ⌥⌘[ / ⌥⌘]        | ⌥⌘[ / ⌥⌘]               |
| Open the pane map                        | Mac only         | `` ` ``                 |
| New tab                                  | ⌥⌘T              | ⌘T                      |
| Go to that tab, or the last one          | ⌃⌥1 to ⌃⌥8, ⌃⌥9  | ⌘1 to ⌘8, ⌘9            |
| Previous / next tab                      | none by default  | ⇧⌘[ / ⇧⌘], ⌃⇧Tab / ⌃Tab |

In the Linux and Windows apps, Ctrl+1 to Ctrl+9 go to tabs too, except from a terminal, which gets those keys. In the Mac app with one pane and one tab, ⌘[ and ⌘] go back and forward. With Vim mode on, Ctrl+H/J/K/L also move between panes and the sidebar, and out of a terminal. The shell gets the key when there's no pane that way, so Ctrl+L still clears the screen in the rightmost pane. In a pane with a [Rex window](#rex-windows), these keys and the pane arrows go through its splits first.

## Move and resize

- **Move.** Drag a pane by its header to another pane's edge. Drop it in the middle of another pane to swap the two.
- **Resize.** Drag the divider between two panes. Double-click it to make them equal, or hold ⌥ (Alt) and double-click to even out every pane. In the web app you can also Tab to a divider and use the arrow keys, Home and End.
- **Maximize.** Double-click a pane's header. Do it again to bring the others back.
- **Go back.** In the Mac app, swipe with two fingers on the trackpad to go back or forward in a pane. In the browser, the swipe goes through the page's own history first, and in the editor through the files you had open. In the web app, a pane's header has a **Back** button, and the browser's Back undoes the last page change in whichever pane it happened.

## Tabs

Each tab has its own panes, and they stay open while you're in another tab. Press ⌘T in the Mac app or ⌥⌘T in the web app (Ctrl+Alt+T off a Mac), or run **New tab** from the command palette. In the web app the tabs take the place of the page's name at the top, once there are two.

Double-click a tab to rename it, and drag tabs to reorder them. Right-click one, or touch and hold it, for **Duplicate**, **Close tab** and **Close other tabs**. In the web app you can also point at a tab and click the ✕ that replaces its number, or middle-click it. **Close tab** is in the command palette too, and closing a tab's last pane closes the tab.

To move a pane to another tab, drag its header onto the tab, or right-click the header and choose **Move to tab**. In the web app, that menu also has **Move to new tab**.

In the web app a chat is open in one pane across all your tabs, so a duplicated tab asks you to pick something else for that pane.

## Give a pane its own window

Press ⌥⌘Return, or drag the pane's header out of the window. To bring it back, press ⌥⌘Return again or drag the window over the main one. Closing the window closes the pane.

## The pane map

Press `` ` `` to see every pane in the tab at once, with the panes in their own windows below. In a text box or a terminal that key types a character, so click the small map of your panes at the top right instead.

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

## Rex windows

A pane in the web app or the Mac app can hold a whole [Rex](/docs/using/conversations/#rex) window, with its splits, zoom and floating panes where Rex has them. Pick a window on the new pane screen, or **New window** or **New session** to start one. Typing "rex" there lists them all. The web app shows Rex on the computer Visor runs on, and the Mac app also shows it on your [linked instances](/docs/settings/instances/#name-and-switch-instances).

Each split shows its name and whether its program is working, done, failed or needs you. If it runs a coding agent, the agent's icon opens the [chat view](/docs/using/conversations/#chat-view-for-agent-clis). The pane keys skip floating panes, so click one to type in it.

Rex keeps one size for each terminal, so Rex's own app shows it at the size it has in Visor. In the web app, showing a window fits its terminals to the pane. In the Mac app, clicking into one does. Closing the pane leaves the window running in Rex. If the window closes in Rex, the pane says "This Rex window closed" and lets you pick something else.

## Closed panes and restarts

Reopen brings back the last 10 panes you closed, until you quit Visor or, in the web app, reload the page. In the web app a tab comes back with all its panes. A terminal comes back with its shell and what was on the screen. In the Mac app, if a program is running in it, Visor asks **Close and end** first, and closing ends it for good. In the web app the program keeps running, and the new pane screen lists it under **Detached terminals**.

When you open the Mac app again, your tabs, panes and separate windows are where you left them. In the web app, reloading the page brings the tabs and panes back, and so does opening the same address in that browser. The browser remembers one split window, the last one you used. Opening Visor's home address shows one page, and so does a copied link in another browser.

Terminals reconnect to their shells. Visor ends a shell that has been idle without a window for an hour. In the Mac app its pane then starts a new one in the same directory. In the web app the pane says "That terminal has closed." and lets you pick something else.

## Limits

- 9 tabs, with 9 panes in each. The Mac app also has up to 6 panes in their own windows.
- A pane is at least 320 by 200 points, so a small window fits fewer. A phone-width browser window shows one pane, and the others come back when you widen it.
- 16 terminals open at once, not counting Rex.
