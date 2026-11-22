---
title: Desktop app
description: How the desktop app runs, closing versus quitting, your shell environment, macOS permissions, opening projects in your editor, the conversation browser and the licenses it carries.
---

The desktop app is a window onto Visor's backend, which keeps running when the window closes. To install it, see [macOS](/docs/install/macos/) or [Linux](/docs/install/linux/). To build and install it from your own checkout, see [run from source](/docs/install/from-source/).

## Update the app

The backend runs inside the app bundle. Stop it and quit Visor before replacing the app. On macOS, choose **Stop Backend** from the Visor menu, or run `bun run backend:stop` from a checkout. Stopping drains running work first.

**About Visor** in the Visor menu shows the version and the commit the app was built from, like **Version 0.1.0 (abc123def)**. `-dirty` after the commit means the checkout had uncommitted changes, and `no-commit` that it was built without git, as from a source archive. The backend's log names the same build each time it starts.

## Close versus quit

On macOS, the close button or ⌘W hides the window. Visor keeps running and notifications still arrive. Click its Dock icon to return, or quit with ⌘Q.

On Linux, closing the window quits the desktop app because there is no Dock to restore a hidden window. The backend keeps running. Open Visor again from the app menu.

Settings, Background controls the backend on this computer: **Start Visor when you log in** and a stop control. On macOS, the Visor menu also has Restart Backend and Stop Backend. A restart stops the backend, drains running work and opens the app again on a fresh backend.

## Your shell environment

The backend runs with your login shell's environment, as a terminal does: your `PATH`, tokens like `JIRA_API_TOKEN` and whatever else your shell profile exports. Reading the shell can take a second or two. So on macOS the app keeps a copy of what it last read and starts the backend with it at once. Then it reads your shell behind it and keeps that fresh read for next time.

**Stop or restart the backend from the app and it reads your shell fresh.** Stop Backend and Restart Backend, from the Visor menu or Settings, forget the copy. The next backend then waits for your shell, as a terminal does after `source ~/.zshrc`. `bun run backend:stop` from a checkout stops it without forgetting the copy.

Quitting the app leaves the backend running, so a change to your profile doesn't reach it until the backend starts again. When it starts again without being stopped from the app, as after a reboot, Visor starts it with what it last read and reads your shell behind it. If your shell changed, `backend.log` and Settings, Background name the variables that were added, changed or removed, never their values, and Background offers **Restart backend** to apply them.

If Visor can't read your shell at all, for example because it takes longer than 15 seconds while you're offline, the backend keeps the environment Visor last read. Each launch that starts the backend says so in `backend.log` and Settings, Background, with the reason, until a read succeeds. While that's so, stopping or restarting the backend keeps the copy rather than reading fresh, since it's the only environment that works. Fix your shell profile, then restart the backend.

The first launch, starting at login and a backend started from a checkout read your shell first. On Linux, Visor reads your shell each time it starts the backend and keeps no copy.

### The copy in the Keychain

The copy is one item in your login keychain, `dev.visor.desktop`, named "login environment" with the build of Bun that made it. It holds exactly the environment the backend gets, nothing more. Visor never lets macOS ask about it. If reading it would show a dialog, or the keychain is locked, refuses or doesn't answer within two seconds, Visor waits for your shell and says why in `backend.log`.

macOS lets the program that made the item read it without asking. That's the Bun inside Visor.app, which is the Bun Visor was built with, byte for byte. So your own `bun` of the same build reads it without asking too, as does anything that runs under it. For a Bun its makers signed, any Bun they signed matches. Other programs get macOS's dialog, and agents running in [the sandbox](/docs/using/agent-tools/#sandbox) can't reach the Keychain at all.

If your shell profile asks before giving out a secret, like `op read` behind Touch ID, `security find-generic-password` on a protected item or `pass` behind pinentry, the copy holds the answer, and that Bun reads it without asking. If you rely on that prompt, turn off **Start with the environment from the last launch** in Settings, Background. Off, Visor forgets the copy, never opens the Keychain again and waits for your shell at every start, as it did before.

Stopping or restarting the backend from the app forgets the copy, and so does signing out of the Mac app's backend from any browser or window. A backend you run from a checkout doesn't touch the Keychain. Forgetting leaves the item with only a mark in it, and no environment. To remove the item itself, open Keychain Access, search for `dev.visor.desktop` and delete it. A Visor update that brings a new build of Bun starts a new item, since macOS won't let the new Bun read the old one without asking. Delete the old one in Keychain Access.

## macOS permissions

Setup and Settings share a macOS permissions section. It shows only in the desktop app while you're looking at this Mac's own instance. Each row explains the permission and opens its System Settings pane.

App Management and Full Disk Access offer **Show Visor in Finder**. It selects the running app so you can add it with **+** or drag it into the settings list. Visor never edits macOS's permission database or grants itself access.

**Allow notifications** asks macOS for access. If you denied it, it opens Notifications settings. **Request access** under Local Network starts a short network browse so macOS can ask.

### Local Network

The backend needs Local Network access to reach anything at an address on your network, like your linked instances, Home Assistant, Beszel and Immich. Services on the internet don't need it. macOS asks once, the first time Visor reaches something on your network.

macOS gives a process the permissions of the app responsible for it. Visor starts the backend through a small part of the app itself, which stays with the backend for as long as it runs. So the backend keeps Visor's Local Network and Full Disk Access after you quit the window, and System Settings lists it as Visor. That part has no window or Dock icon, and it stops when the backend stops.

If you denied access, linked instances show as away and local services don't answer, while the internet still works. Open System Settings, Privacy & Security, Local Network, turn Visor on, then choose **Check again** here. If the switch is on but has no effect, as after a new ad hoc signed build from source, turn it off and on again, then choose **Restart Backend** from the Visor menu.

### What the checks can confirm

macOS only reports the notifications answer directly. Opening the section, returning to Visor or choosing **Check again** tests what Visor can check. A row says **Confirmed** only after a successful test.

| Permission       | Check                                                                                                                                                   |
| ---------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Full Disk Access | The backend tries to open a protected file.                                                                                                             |
| Local Network    | Visor contacts this Mac's router. Any reply confirms access. A connection failure from macOS means **Off**. The first check can trigger macOS's prompt. |
| App Management   | Visor reads its own row from the permission database. This needs Full Disk Access.                                                                      |

Anything else says **Can't confirm** and explains how to turn it on. A missing check doesn't necessarily mean access is off.

Downloads are signed with Visor's Developer ID, so approvals carry over to each update. Builds from a checkout without a [local signing identity](/docs/install/from-source/#keep-macos-permissions-across-builds) are signed ad hoc, so an approval belongs to one exact build. After a new build, a switch may look on without applying to Visor. Remove Visor with **−**, then add it again.

## Open projects in an external editor

Settings, Editor detects editors on the computer running the desktop app. Choices include System default on macOS, VS Code, Zed and Neovim in Herdr, where their executables are available. Detection checks paths without launching editors.

Editor changes save with the rest of Settings and count as unsaved when you leave. Choices and SSH mappings stay on that computer, not in linked settings. Browsers and the installed web app explain that the desktop app is needed instead of trying to launch an editor.

Editor actions appear on conversations, code files and diff files, with the saved editor's name and logo. Project actions open the project. File actions can go to a line. Visor launches an editor only when you click.

### Remote projects

Remote instances need an explicit SSH mapping. Visor never downloads a remote file or treats its path as local.

| Editor          | Remote behavior                                                                                                                                                                                                                                               |
| --------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| VS Code         | Opens a remote project plus a selected file.                                                                                                                                                                                                                  |
| Zed             | Opens a selected file directly over SSH, including its line, without forcing a new window. Normal window selection may reuse a workspace. Its CLI can't take the project root and a remote file together. Project-only actions open the root in a new window. |
| Neovim in Herdr | Uses an already configured machine, creates a workspace at the project root and opens Neovim in the root pane. Visor doesn't install a remote Herdr server.                                                                                                   |

On macOS, System default opens a project in Finder and a selected file in the default text editor. Other platforms need a supported editor.

Visor doesn't open VS Code workspace files as selected files, because that would replace the project you asked for. Open the project first.

## Conversation browser

The globe button or ⌘B toggles a conversation's browser pane. It opens at half the conversation's width and keeps its page, sign-ins and scroll while hidden. The toolbar's X closes it. The next pane opens on a new tab, still signed in. A linked instance's chats, shown in the same window, can use it too once you allow it. See [chats from linked instances](#chats-from-linked-instances). To use a tab in your own Chrome instead, see the [browser extension](/docs/using/browser-extension/).

The pane has tabs with page icons. **+** opens one, as does a link that asks for a new window. As in Chrome, a page calling `window.close()` closes its tab only when a page opened that tab. Visor's browser tools see every tab and open pages in the visible one. When an agent opens a page and the pane isn't showing, as when the chat isn't open in the window, the tools use the Chrome debugging address from Settings, Browser until the conversation has a pane. If that Chrome isn't running, the agent hears that neither browser answered, and its next page tries the pane again. Without an address, Visor tells the agent to open the chat in the window or set one.

### Sign-in popups

Sign-in pages that use popups, like Firebase's, work in the pane. A page's `window.open` opens the popup as a new tab linked to the page that opened it:

- The opening page gets a window handle. Its `closed` turns true once the tab closes, and its `close()` and `postMessage` reach the tab.
- Pages in the popup tab get a `window.opener` whose `postMessage` reaches the opening page. Setting `window.opener` to null cuts the link.
- The popup sees the opening page's frames from its own site, as they were when the popup opened. A sign-in page can read such a frame's address and post it a message with one message port, which is how Firebase hands the result to its hidden frame. Frames from other sites throw when read and take no messages.
- Messages carry plain JSON data and arrive only at the origin the sender named. Visor checks the sender's origin with the browser itself, so a page can't claim to be another site. A page its site serves sandboxed speaks for no site. A message to a frame is delivered only when the popup's page and the frame have the same origin.
- The link lasts until either tab closes. Other tabs, links with `target="_blank"`, `noopener` windows and pages whose security policy blocks Visor's script open plain tabs.

The browser keeps each site's storage apart as Chrome does, so a sign-in that only hands its result over through storage still fails.

A new tab lists web servers running on this Mac, with each server's icon and the ticket that started it. While the proxy that serves worktrees' `.localhost` addresses runs, it lists every address the proxy serves whose server answers, APIs included, and **Proxy dashboard**, the proxy's own status page. A server behind the proxy appears under its `.localhost` address only. When servers on plain `localhost` ports run too, the two sit on **Proxied** and **Localhost** tabs, with Proxied first. The address bar suggests pages the pane actually showed. The code button opens developer tools for the visible tab.

### Send a screenshot or element to Visor

1. Use the pointer button to open the inspector. Hover highlights an element, click picks it and Escape cancels. Use the camera button to capture the whole view instead.
2. The pick waits above the composer as a thumbnail. Press it to add arrows, boxes or freehand marks.
3. Send the message. Visor receives the marked screenshot, outlined element, selector, text, main styles and trimmed HTML.

Development pages also give the element's React, Vue, Svelte or Angular components and their files. React 18 and Svelte include the line number.

A message takes four picks, which count toward its six image limit.

The pane saves sign-ins on this machine, so they last through a closed pane and a restart. All the tickets and chats in one project share a profile, so you sign in to a site once per project and every ticket after that is signed in too. Tickets running side by side share those cookies, so signing out in one signs out all of them. Removing the project clears its profile. General chats share one profile of their own, so a sign-in in one carries to the next. A conversation that's neither, like a chat in a folder that isn't a project, gets a profile of its own that goes when the conversation is removed. See [general chats and memory](/docs/using/bot/#general-chats-and-memory).

The toolbar's sign-out button, **Sign out of this browser**, clears the profile the pane is using after you confirm, and reloads its pages. In a project, that signs out every ticket and chat in it.

### Chats from linked instances

The window can show the pages of a [linked instance](/docs/settings/instances/). Turn on **Let linked instances use this Mac's browser pane** in Settings, Browser, and that instance's chats can open a pane here. It's off by default. The switch shows only in the desktop app, on this Mac's own page.

With it on, the globe on a linked instance's chat opens a pane on this Mac, and that instance's agent drives it through the link. The other instance never gets this Mac's DevTools port or its cookies. Each instance and each of its chats gets a profile of its own, so their sign-ins stay apart from each other and from this Mac's own panes.

A pane for another instance works like this Mac's own, with these differences:

- It opens only `http` and `https` addresses, never files or addresses on this Mac itself. That means `localhost` and names ending in `.localhost`, `127.0.0.0/8`, `0.0.0.0`, `::` and `::1`, written plainly or as IPv4-mapped IPv6. Once a page moves itself to one of these, the agent can't read it or click in it.
- The agent never fills credentials or vault logins in it. Its simulator and emulator tools act on its own instance's devices, not this Mac's.
- Screenshots can come back as a JPEG, shrunk to fit through the link. A screenshot the agent saves is that shrunk image.
- The pointer and camera buttons are hidden, so you can't pick an element or capture the view.
- A popup's messages to a frame of the page that opened it get no reply, so a sign-in that finishes that way in a popup doesn't finish.
- A button in the toolbar shows the instance's icon and color. Point at it, tab to it or tap it, and for an instance named Cake it says **Cake's agent is using this Mac's browser pane.** It lights up for 5 seconds after the agent acts on a page.
- Its sign-out button signs out of that chat's pane only, since no other chat shares its profile.

The pane can take up to about 2 seconds to appear after the chat opens, since the board checks linked panes in the background. When the chat isn't open in this window, the agent uses the Chrome debugging address set on its own instance, as above. A chat whose pane opened on another computer keeps it there, and its own instance's window shows no pane for it. With the switch off, the globe says **Cake can't use this Mac's browser pane yet.** Its **Open Settings** opens this Mac's Settings at the switch. The agent's error says to turn the switch on.

Known limits:

- An address whose name points at this Mac, like a public name that resolves to `127.0.0.1`, gets past the address check.
- Any page shown in the window can already make a pane in any profile, this Mac's own included, and see what it's signed in to. That comes from Electrobun, the framework the app is built on, and this switch doesn't change it.
- **Sign out of this browser** doesn't clear a pane's sign-ins on macOS today, in any pane. That's a separate bug. Deleting a chat on the other instance doesn't clear its pane's sign-ins here either.

## Licenses

The app carries the licenses of the third-party code in it, from Bun and the Chromium Embedded Framework to every npm package and font, in `THIRD-PARTY-NOTICES.md` in its `licenses` folder: `Visor.app/Contents/Resources/app/licenses` on macOS, and `Resources/app/licenses` in the Linux install. The [repository's notices](https://github.com/ChadLefort/visor/blob/main/THIRD-PARTY-NOTICES.md) sum up every download's.
