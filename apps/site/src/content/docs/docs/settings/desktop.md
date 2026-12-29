---
title: Desktop app
description: How the desktop app runs, closing versus quitting, your shell environment, macOS permissions, opening projects in your editor, the conversation browser and the licenses it carries.
---

The desktop app is a window onto Visor's backend, which keeps running after the window closes. See [macOS](/docs/install/macos/), [Linux](/docs/install/linux/) or [run from source](/docs/install/from-source/) to install it. The [Windows app](/docs/install/windows/) has its own page, because Visor runs in WSL there.

On a Mac, this page is about the app you download. [Visor Web](/docs/install/from-source/#the-web-based-app), the web-based app you build from source, is a different one. Only the Linux app and the web-based app have Settings, Background, and only the web-based app has the saved shell environment and **Show Visor in Finder**.

## Update the app

Because the backend runs from inside the app bundle, stop it and quit Visor before replacing the app. On macOS, choose **Stop Backend** from the Visor menu, or run `bun run backend:stop` from a checkout. Stopping drains active work first. On Windows, [stop Visor from the tray](/docs/install/windows/#update-and-uninstall) before you run the new Setup.

**About Visor** shows the version. In the web-based app it also has the build commit (such as **Version 0.1.0 (abc123def)**), where `-dirty` marks uncommitted source changes and `no-commit` marks a build without git. In every app, the backend logs the version and commit on startup.

## The window on Linux and Windows

The window has no title bar. Drag Visor's top row to move it, and double-click that row to maximize it or put it back. The buttons to minimize, maximize and close are in the top right corner, in your theme's colors. F11 fills the screen, and pressing it again goes back.

**☰** at the top of the rail has **New chat**, **Settings**, the [Help links](/docs/settings/settings/#help), **Restart Visor** and **Quit Visor**. On Linux, **Quit Visor** leaves the backend running, just like closing the window. On Windows it stops Visor and its agents too, and asks first unless no agents are working. In a narrow window ☰ opens the sidebar instead.

## Close versus quit

On macOS, closing the window (⌘W) hides it while Visor keeps running and delivering notifications. Click the Dock icon to reopen it, or press ⌘Q to quit the window. With the window closed, the Mac app's menu bar icon still shows what needs you and what's running. From there you can approve a stage, start a chat, choose **Talk to Visor**, or **Pause automatic runs**. The Dock icon counts what needs you, and its right-click menu has **New Chat** and **Recent Chats**.

To start a chat with text from another app, select it there and choose **Services**, **Send to Visor** from that app's menu.

On Linux, closing the window quits the desktop app because there is no Dock to restore hidden windows. The backend keeps running; relaunch Visor from your app menu.

On Windows, closing the window hides it and Visor stays in the tray. [Close, switch and stop](/docs/install/windows/#close-switch-and-stop) says what its menu does.

On Linux, Settings, Background controls **Start Visor when you log in** and lets you stop the backend. On macOS, turn on **Launch Visor at login** in Settings, General, and use **Restart Backend** and **Stop Backend** in the Visor menu. Restarting drains running work and starts a fresh backend. Stopping asks first if chats are running. Once the backend has stopped, the menu has **Start Backend**.

## Your shell environment

The backend runs with your login shell's environment (`PATH`, keys like `ANTHROPIC_API_KEY` and other exports from your shell profile). Reading a login shell can take a couple of seconds, so the web-based Mac app caches the last read and starts the backend with it immediately. It then reads your shell again in the background for the next start. Every other Visor reads your shell each time the backend starts, so the rest of this section is only about the web-based Mac app.

- **Reloading shell changes.** Choose **Stop Backend…** or **Restart Backend…** from the Visor Web menu, or **Stop Visor's backend** in Settings, Background, to discard the cached copy and read your shell fresh. Running `bun run backend:stop` from a checkout stops the backend without clearing the cache.
- **Detecting drift.** Quitting the window leaves the backend running. When the backend later starts from the cache, such as after a reboot, the background shell read may find differences. `backend.log` and Settings, Background then list the changed variable names, never their values, and Settings offers **Restart backend**.
- **Shell read failures.** If your shell profile fails or times out after 15 seconds, the backend keeps the cached environment and reports the reason in `backend.log` and Settings, Background until a read succeeds. While broken, restarting keeps the working cache instead of clearing it.
- **Exceptions.** First launch and login startup read your shell directly without caching.

### The copy in the Keychain

The web-based app stores the cached environment in one login keychain item (`dev.visor.desktop`, labeled "login environment" with the Bun build that wrote it). Visor never triggers a Keychain prompt; if reading would prompt, fails or takes over 2 seconds, Visor falls back to reading your shell and logs why in `backend.log`.

macOS allows the exact Bun binary inside `Visor Web.app` (and any matching Bun build or binary signed by Bun's makers) to read that item without prompting. Other programs trigger a macOS prompt, and [sandboxed agents](/docs/using/agent-tools/#sandbox) can't reach the Keychain at all.

If your shell profile fetches secrets behind an interactive prompt (such as `op read` with Touch ID, `security find-generic-password` or `pass`), the Keychain cache stores the resolved values. To preserve those prompts on every start, disable **Start with the environment from the last launch** in Settings, Background. Turning it off clears the cache, stops using the Keychain and reads your shell on every start.

Stopping or restarting the backend from the app, or signing out of the Mac app's backend from any browser, clears the cached environment (leaving a blank marker item). Delete `dev.visor.desktop` in Keychain Access to remove the item completely. Visor updates with a new Bun build create a new item; delete older ones in Keychain Access. Backends run from a checkout never touch the Keychain.

## macOS permissions

Settings, Permissions lists the macOS permissions Visor can use and whether each is on. They're all optional, and Visor works without them:

| Permission       | What it's for                                                                                            |
| ---------------- | -------------------------------------------------------------------------------------------------------- |
| Notifications    | Tells you when work needs you.                                                                           |
| App Management   | Lets agents update other apps.                                                                           |
| Local Network    | Reaches your linked Visors and devices at home.                                                          |
| Full Disk Access | Lets agents open files macOS protects, like Mail.                                                        |
| Accessibility    | Lets agents see, click and type in other apps. You can [allow only some apps](#allow-only-some-apps).    |
| Screen Recording | Lets you and agents take screenshots. Agents need Accessibility for that too. Visor never records video. |
| Microphone       | Lets you talk to Visor and dictate.                                                                      |

When the Mac app uses a backend on another computer, it lists only Notifications, Screen Recording and Microphone. In the web-based app the page is called macOS permissions, and it appears only when viewing this Mac's own instance.

In the Mac app, **Allow…** asks macOS for a permission you haven't been asked about. **Open System Settings** opens the right pane for one that's off or can't be confirmed, with a small guide that says what to do there. Visor never modifies macOS's permission database.

In the web-based app, App Management, Full Disk Access, Accessibility and Screen Recording include **Show Visor in Finder** so you can find it when you press **+** in System Settings. **Allow notifications** requests notification access (or opens Notifications settings if denied), and **Request access** under Local Network triggers a brief browse so macOS can prompt.

### Allow only some apps

From macOS 27.3, Accessibility is called **System & App Protection Override** in System Settings, and allowing every app comes with a strong warning. You don't have to do that. Press **+**, choose Visor, then **Choose Apps**, and add the apps agents may use. The first time an agent uses one, macOS asks you and allows it until tomorrow. Apps you didn't add stay off limits.

### Screen Recording

macOS warns about this one more than once. If it asks to quit Visor after you turn it on, **Later** is fine. After the first screenshot, macOS asks again and warns that Visor could record your screen and audio. Visor only takes pictures, so choose **Allow** to keep screenshots working.

### Local Network

The backend needs Local Network permission to reach addresses on your LAN, such as linked instances, Home Assistant, Beszel and Immich. Internet services don't require it.

On a Mac, a small background process of the app stays alive with the backend. That way the backend keeps the app's Local Network and Full Disk Access after you quit it, however it was started. It has the permissions of the app it runs from: Visor, or Visor Web.

If you denied Local Network access, linked instances show as away and LAN services fail while internet access still works. Enable Visor in System Settings, Privacy & Security, Local Network, then click **Check again**. If the toggle is already on after an ad hoc source build, toggle it off and on, then choose **Restart Backend** from the Visor menu.

macOS can refuse the local network to a backend that the web-based app's **Start Visor when you log in** starts, even with the toggle on, until that backend restarts. For its first minutes after login, that backend checks your router. If macOS refuses the connection twice in a row, launchd restarts the backend, once per boot. `backend.log` records the check and why each instance went offline, such as `EHOSTUNREACH`.

### What the checks can confirm

Notifications, Microphone (only in the Mac app), Accessibility and Screen Recording report their status directly. Accessibility shows as on if you allowed only some apps. When the backend is on another computer, Screen Recording shows **Can't confirm** until you turn it on and reopen the Mac app. For the other permissions, opening the section, returning to Visor or clicking **Check again** runs probes and shows **On** (**Confirmed** in the web-based app) only when a test passes:

| Permission       | Check                                                                                                                                      |
| ---------------- | ------------------------------------------------------------------------------------------------------------------------------------------ |
| Full Disk Access | The backend tries to open a protected file.                                                                                                |
| Local Network    | Visor contacts this Mac's router. Any reply confirms access; a macOS connection failure reports **Off**. The first check may prompt macOS. |
| App Management   | Visor reads its own row from the permission database (requires Full Disk Access).                                                          |

Unverified rows show **Can't confirm** with instructions; an unconfirmed check doesn't always mean access is off.

Release downloads use Visor's Developer ID, so permissions persist across updates. Source builds without a [local signing identity](/docs/install/from-source/#keep-macos-permissions-across-builds) use ad hoc signatures tied to a single build; after rebuilding, remove Visor with `-` in System Settings and add it again.

## Open projects in an external editor

Settings, Editor detects installed editors on the desktop app's machine without launching them, including System default (macOS), VS Code, Zed and Neovim. Choices and SSH mappings save with Settings and stay local to this machine. Web browsers and the installed web app can't launch local editors.

Neovim shows up when [Multiplexer Links](https://github.com/ChadLefort/multiplexer-links) is installed. It opens the file, or the whole project directory, in Neovim in a new tab of your multiplexer (Rex, tmux or Herdr, chosen in its own settings). It opens a remote instance's files on that instance's own host, which Multiplexer Links must list in its remote hosts.

Editor buttons appear on conversations, code files and diff files to open a project or jump to a specific line. Visor only launches an editor when you click.

### Remote projects

VS Code and Zed open a remote instance's project through an explicit SSH mapping. Visor never downloads remote files or treats remote paths as local.

| Editor  | Remote behavior                                                                                                                                                                   |
| ------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| VS Code | Opens a remote project and the selected file.                                                                                                                                     |
| Zed     | Opens a selected file over SSH at its line without forcing a new window (its CLI can't combine project root and remote file). Project-only actions open the root in a new window. |
| Neovim  | Opens the selected file at its line, or the project directory, through Multiplexer Links on the instance's own host.                                                              |

On macOS, System default opens projects in Finder and files in the default text editor. Visor won't open VS Code workspace files as selected files because doing so replaces the requested project; open the project first.

## Conversation browser

Click the globe button or press ⌘B to open a conversation's browser pane. In the Mac app, doing it again moves to the pane, or closes the pane and its tabs if you're already in it. **Reopen Closed Pane** (⌘⇧T) brings the tabs back and reloads them.

In the web-based and Linux apps, the button and the key hide the pane and show it again. Hiding it preserves open pages, sign-ins and scroll position; closing it with X clears the tabs while keeping sign-ins. Linked instances' chats can also use this pane when enabled ([chats from linked instances](#chats-from-linked-instances)). To connect a tab in your own Chrome browser instead, see the [browser extension](/docs/using/browser-extension/).

The pane supports multiple tabs, `window.open` and `window.close()` (only for script-opened tabs), and developer tools via the wrench button (the code button in the web-based and Linux apps).

The address field opens an address, or searches for anything else with the engine you pick under **Search engine** in Settings, Browser: DuckDuckGo (the default), Google, Bing or Brave. In the Mac app, suggestions come only from that engine, so what you type goes to no other. Brave refuses suggestion requests from Visor, so with Brave only your open tabs, sites and history are suggested. A plain name like `example.com` opens over https. Anything on this Mac or your local network, or typed with a port, opens over http.

In the Mac app, ⌘R or F5 reloads the page, and F12 or ⌥⌘I opens and closes its developer tools. Right-click a toolbar button to hide it, or pick **Customize toolbar…** in the **More** menu to show, hide and reorder them all. Hidden extensions move to the extensions menu (the puzzle piece) and hidden buttons to **More**, as do any that don't fit.

A new tab is a page with its own address field (**⌘L** goes to it) and up to four sections: **Favorites**, **Proxied** (a card per ticket or project behind the `.localhost` proxy, with a button per service, plus **Proxy dashboard**), **Localhost** (servers on a port) and **Recent**. Typing filters all of them, and a line under the field says what Return opens. Star a row to add it to Favorites, or use **Add to Favorites** on an open page (the star in the toolbar, or the **More** menu in the Mac app). **Customize** turns sections on and off, reorders them, removes favorites and picks the search engine; Settings, Browser has the same section choices. In the Mac app, **New tab** (⌥⌘T) opens a small search box over the page you're on instead: type an address or a search, or pick an open tab, a site or a page from your history. Return opens it in a new tab, or switches to a tab that's already open, and Escape closes the box. You get the full page when no tab is open. With **Proxied** off, its servers show under Localhost by port. Sections and favorites save with your portable settings, while Recent stays on that device.

Visor's browser tools inspect all tabs and navigate the active tab. If an agent opens a page while the pane is hidden or the chat isn't open, the tools use the Chrome debugging address in Settings, Browser until a pane exists. If neither is available, they report an error.

In the Mac app, Settings, Browser lists the Chrome extensions in Visor's own browser. **uBlock Origin Lite** comes with Visor and is on by default. To add another, paste its Chrome Web Store link there and click **Add…**, or open its store page in Visor's browser and click **Add to Visor**. Visor says what the extension can read and change before you add it. Each one has a switch and, while it's on, **Allow in ticket chats**, which is off at first. **Remove…** deletes one you added. Settings also lists the shortcuts an extension asks for; Visor's own keys win when both want the same one. New versions arrive the next time Visor starts, and one that asks for more access waits until you agree. An extension that reads a page only when you click its button in Chrome can read every page you open here, and items that extensions add to the right-click menu don't appear.

When a page crashes in the Mac app, the pane says so and offers **Reload**; it never reloads by itself. A page that ignores your clicks or typing for 15 seconds offers **Wait** and **Reload**. Chromium can't notice that in a tab where Vim keys, the developer tools or an agent's browser tools are in use.

In the Mac app, a page can open a new tab only when you click something.

### Microphone and camera

In the Mac app, a site has to ask before it can use the microphone or camera. A line under the toolbar names the site, with **Allow** and **Don't allow**. The page waits until you answer, and the line goes away when you leave the page.

- Visor remembers the answer for that exact address: `https` or `http`, host and port. Another subdomain or port asks for itself.
- With the keyboard, move up from the page to reach the line. Escape there means not now: the site is refused this time and can ask again when you open or reload the page.
- Only `https` pages can ask, and pages on this Mac (`localhost`, names ending in `.localhost`, `127.0.0.1` and `::1`). Visor refuses all others without asking, and also refuses any page that wants to record the screen.
- A page of another site inside the one you opened asks in its own name, and the line says where it's shown.
- While a page uses the microphone or camera, its tab shows a small icon.
- To change an answer, open the **More** menu on that site. Turn the microphone or camera on or off there, or pick **Ask again next time**. A page that still uses what you turned off reloads. **Sign out of this browser** clears all answers. A ticket's or local task's answers end with its pane.
- A page an agent opens asks you in the same way. Agents can't answer, but once you've allowed a site, that also counts for its pages in an agent's tab.
- macOS also asks once whether Visor itself can use the microphone or camera. For the microphone it can ask as soon as a page does, before you've answered the line. If you refuse it there, the line says so when you allow a site, and has **Open System Settings**.

On Linux and in the web-based Mac app, the browser asks in a window of its own, which doesn't name the site. It asks for the microphone and camera together and remembers the answer for up to a day, until you quit the app. Visor can't change or show those answers.

### Downloads

In the Mac app, a file you download by clicking in a page, or pressing Return or Space there, goes to your **Downloads** folder. A line under the toolbar shows its progress, with **Cancel**. Once it's saved, the line has **Show in Finder**. If it failed, it says why. The first time, macOS may ask whether Visor can use the folder.

- One click saves one file. If a page tries to save a file without a click, or a second one after it, the line asks first, with **Save** and **Don't Save**. After **Don't Save**, that site can't ask again in the tab until you click in it.
- A file never replaces another. If the name is taken, it gets a number, like `report (1).pdf`.
- macOS treats the file as downloaded from the internet and checks it before you first open it.
- Closing the tab stops any unfinished download and deletes what it had saved so far.
- A tab an agent opened or is using saves nothing, not even when you click. Open the page in a tab of your own instead.

### Sign-in popups

In the Mac app, a popup opens as an ordinary new tab with no link to the page that opened it, so a sign-in that has to report back to that page can't finish.

In the web-based and Linux apps, popup-based sign-ins (such as Firebase) open as a linked tab via `window.open`:

- The opener gets a handle with `closed`, `close()` and `postMessage`; the popup gets `window.opener` (setting it to `null` breaks the link).
- Popups can read same-origin frames from the opener and send them messages (including one `MessagePort`). Cross-origin frames throw and reject messages.
- Messages pass plain JSON and enforce exact target and browser-verified sender origins; sandboxed pages have no origin.
- Links end when either tab closes. `target="_blank"`, `noopener` windows and CSP-restricted pages open as plain tabs.
- Per-site storage isolation matches Chrome, so sign-in flows that rely solely on shared storage still fail.

### Send a screenshot or element to Visor

1. Click the pointer button to inspect and pick an element (Escape cancels), or click the camera button to capture the full viewport.
2. Click the thumbnail above the composer to annotate with arrows, boxes or freehand marks.
3. Send the message. Visor attaches the image, selector, text, key styles and trimmed HTML. Development builds also include React, Vue, Svelte or Angular component names and files (plus line numbers for React 18 and Svelte).

A message accepts up to 4 browser picks, counted toward the 6-image limit.

In the Mac app, all chats share one profile saved on disk, whether or not they're in a project. Each ticket and local task has its own profile, kept only in memory, so its sign-ins end with its pane.

In the web-based and Linux apps, sign-ins persist on disk by profile:

- **Projects.** All tickets and chats in a project share one profile. Signing out affects every conversation in that project; removing the project clears it.
- **General chats.** Share one dedicated profile. See [general chats and memory](/docs/using/bot/#general-chats-and-memory).
- **Other conversations.** Non-project directory chats get an isolated profile removed with the conversation.

**Sign out of this browser**, in the toolbar (the **More** menu in the Mac app), clears the active profile after confirmation and reloads open pages.

### Chats from linked instances

While the native Mac app shows a [linked instance](/docs/settings/instances/), that instance can see and use every tab open in the app's browser, including sites you're signed in to. There's no switch for it, so link only instances you trust that far.

The [web-based Mac app](/docs/install/from-source/#the-web-based-app) and the Linux app limit it. There, **Let linked instances use this Mac's browser pane** in Settings, Browser lets a linked instance's chats open a browser pane in this window. It's off by default, and works only on the app's own backend. On Linux it says **this computer's browser pane**.

With it on, the remote agent drives the pane over the link without accessing this Mac's DevTools port or cookies. Each remote instance and chat gets its own isolated profile, with these limits:

- Opens only `http` and `https` URLs, blocking local files and loopback addresses (`localhost`, `*.localhost`, `127.0.0.0/8`, `0.0.0.0`, `::`, `::1`, including IPv4-mapped IPv6), and names this Mac resolves to one. Navigating to a blocked address stops agent access.
- Agents can't fill credentials or vault logins, and simulator/emulator tools stay on the remote instance.
- Screenshots may arrive as compressed JPEGs to fit the link.
- The pointer and camera capture buttons are hidden.
- Popups can't message opener frames.
- A toolbar badge shows the remote instance's icon and color and lights up for 5 seconds when the agent acts.
- Signing out clears only that chat's profile.

The pane can take up to 2 seconds to appear after opening a remote chat. When the chat isn't open in this window, the remote agent falls back to its own Chrome debugging address. Once open on another computer, a chat's pane stays there. With the setting off, clicking the globe links to this Mac's Settings switch.

Known limits:

- A DNS name that changes its answer between Visor's check and the pane's own lookup can still reach loopback.
- In the web-based Mac app and the Linux app, any page shown in the window can open a pane in any profile and read its sign-in state; this setting doesn't change that.
- **Sign out of this browser** currently doesn't clear macOS pane sign-ins (a known bug), and deleting a remote chat doesn't clear its local pane profile.

## Licenses

Third-party notices (Bun, Chromium Embedded Framework, npm packages and fonts) ship in `THIRD-PARTY-NOTICES.md` under `Visor.app/Contents/Resources/app/licenses` (macOS, with Chromium's own in `Contents/Resources/Chromium-CREDITS.html`) and `Resources/app/licenses` (Linux and Windows). The Mac app also shows them in Settings, Open-source notices. The [repository's notices](https://github.com/ChadLefort/visor/blob/main/THIRD-PARTY-NOTICES.md) cover every release.
