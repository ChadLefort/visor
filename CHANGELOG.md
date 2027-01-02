# Changelog

Each version's section becomes its GitHub release notes, so write it for the people installing it.

## 0.5.2

**Update every computer, your iPhone, the wall frame and the Chrome extension together.** Visor's apps and servers only talk to their own version. Reload any Visor tab you left open in a browser.

- **Buttons, fields and menus have more room.** They're 36 points tall in the Mac app and on the web, the height Finder uses, instead of 28. The box for a new todo, a new browser tab and a new pane is one larger size. Chips on the iPhone are a little taller too.
- **The message box opens smoothly in the Mac app.** The chat, the alert above it and the box rise together at your display's full rate.
- **The stop button's ring turns with the others.** It now points the same way as the loading ring above it.
- **Vim keys reach folded sections in the Mac sidebar.** `j` and `k` stop on a section's heading, and `Return` folds or unfolds it.
- **Leave the sidebar's search from the keyboard.** `Esc`, `↓` or `Return` goes to the list.
- **Stop this Mac's backend from anywhere.** The Visor menu keeps Restart and Stop Backend while you look at another computer, and asks first if chats are running on this Mac.

## 0.5.1

Visor has a new look. Pages have one row of controls where they had two or three, a thing shows once instead of in three places, and the Mac, web and iPhone apps finally look like the same app.

**Update every computer, your iPhone, the wall frame and the Chrome extension together.** Visor's apps and servers only talk to their own version. Reload any Visor tab you left open in a browser.

### Chats

- **One button for everything linked.** The ticket, the pull request and its checks are icons in the color of their status, right under the title. Click one to open it, or the number for the whole list.
- **The stage is a button too.** It opens the checklist, and a stage shows its result in place when you click it.
- **The details panel is flat,** with links and progress first, and no cards inside cards.
- **A new chat is a page of its own in the Mac app.** It no longer floats over the chat you had open, and it keeps what you typed for each project, even after you quit.
- **Visor's eye has no tile behind it** in any chat.
- **Chats and panes resize with your hand** as you drag a divider, and the text wraps once you let go.

### The sidebar

- **Quick peek.** Rest the pointer on a row to see what it asks, its stages, the last answer and its runs, and answer right there. Press `K` in Vim mode, or `Space` without it.
- **Every row is one line,** projects show their icon and color, and your next events sit above Needs you.
- **Needs you lists five,** then **Show more**.
- **Runs fold into their chat** behind one colored dot for each.

### Pages

- **Home starts clean,** with a greeting and the message box. **Add cards** brings in the ones you want.
- **A usage ring for each provider** on Home, in the provider's color, for the three fullest.
- **One search and one filter button** on every page. The filter menu stays open while you choose, and takes several at once.
- **Jira and the calendar fill the window,** and Jira shows people by photo and first name.
- **Pages fit narrow windows and panes.** Their controls stay in view.
- **Every spinner keeps the same beat,** the send button's too: one turn, then a rest.
- **Code, pane and browser tabs look the same,** and in a narrow pane the browser's tabs fold into one menu.
- **The Space menu is easier to read,** and Backspace goes back a step.

### iPhone

- **Runs fold into their chat,** and search comes before the filter.
- **Touch and hold a chat** to see its provider, stages, last answer and runs.

### Fixed

- An iPhone chat follows the newest message until you scroll up, and follows again once you scroll back down.
- Code no longer shows through the title bar over a pull request's files on the iPhone.
- Files drag from the Code page's tree into a pane with a trackpad again.
- The Mac's **Talk to Visor** panel slides in and out smoothly, and the page moves over with it.
- The wall frame's photos button is no longer cut off.
- A pane that gets smaller no longer leaves a hole while it moves.
- A chat you open again from its pull request shows one header, not two.

### Install or upgrade

| For                             | New install                                                                                              | Upgrade                                                                                |
| ------------------------------- | -------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------- |
| Mac, Apple silicon and macOS 27 | `brew install --cask chadlefort/visor/visor`                                                             | `brew upgrade --cask visor`                                                            |
| Windows (WSL), x64              | [`Visor-Setup.exe`](https://visor.chadlefort.com/docs/install/windows/) in `Visor-0.5.1-windows-x64.zip` | Choose **Stop Visor and its agents** from the tray, then run the new `Visor-Setup.exe` |
| The terminal, on a Mac or Linux | `brew install --cask chadlefort/visor/visor-cli`                                                         | `brew upgrade --cask visor-cli && visor durable start`                                 |

Without Homebrew, use the files below: `Visor-0.5.1.dmg` for the Mac app, the `.deb`, `.rpm` or Arch package for Linux on x86-64, a `Visor-Terminal` file for the terminal, and `Visor-Frame-0.5.1.apk` for a photo frame. The [install docs](https://visor.chadlefort.com/docs/install/macos/) have the steps for each. Apple has notarized the Mac files, and every file has a `.sha256` beside it.

## 0.5.0

This release is about doing less, better. Visor is about 68,000 lines smaller, a few things almost nobody used are gone, and the time went into the Mac app's keyboard and comments, faster lists and pages, and errors that say what happened.

**Update every computer, your iPhone, the wall frame and the Chrome extension together.** From this release on, Visor's apps and servers only talk to their own version. Reload any Visor tab you left open in a browser.

### Comments on code

- **Comments open under their line on the Mac,** in the editor, a chat's changes, a commit, a review and a pull request, as they already did on the web. The drawer is now a list that jumps to the line.
- **A half-written comment stays put** when you switch files, commits or pages, and one that failed to send says so and stays ready to send again.
- **Reviews on the Mac take comments under a line,** like a pull request does.

### The Mac app

- **The keyboard goes where you're looking.** A page you leave gives up the keyboard and gets it back when you return, the code editor takes it when you open a file, and Ctrl+H, J, K and L get out of every search field.
- **VoiceOver names every button in the toolbar** and opens the change or commit you picked.
- **Settings follow the instance.** Switching instances keeps Settings open and shows that instance's settings.
- **A page's buttons in a split** sit clear of the pane's title, without a second line under them.
- **Resizing Home's message box keeps up with your hand,** and lists no longer flash macOS's gray bar when you come back to them.
- **Jira in a tab rests when nothing is happening.** It used to keep about half a processor core busy.
- **What you type in a new tab stays** when it's the first one you open.
- **A page in its own window can start work with the main window closed.** Visor brings that window back when it asks where to run.

### Everywhere

- **Settings, Storage** shows what fills Visor's database and removes archived chats. Removing a chat now really deletes it.
- **Pages ask for less.** Commits, file search, pull request images, the model picker and long lists load or scroll with fewer requests and less work.
- **Your favorite models follow you into a VM.** A chat in a VM lists the same favorites and hidden models as your other chats, and starring one there no longer drops the rest.
- **A message to a terminal agent no longer hangs when Rex quits,** and Visor can stop while one is being sent.
- **What failed says so.** Pages that couldn't load, saves that didn't go through and a browser pane that never opened now tell you why and offer to try again.
- **Compare with working tree** in a chat's History on the iPhone shows the commit you picked, not the last comparison.
- **Nothing you typed disappears quietly.** The iPhone asks before it drops an edited todo, event, cron, persona or memory, and removing a memory asks first.
- **Read-only stages run fewer commands.** They refuse every `curl` and `rg` option that could write a file or start a program.
- **Spinners turn together.** Rings for running chats and agents make one turn, rest a moment and turn again, all in step.
- **Locks, garage doors and alarms open when you ask, by voice too.** An agent acting without a message from you now has to ask first, in every chat.
- **The wall frame reads its controls aloud properly** and names cameras in words.

### Gone

- **Let VMs use your instances.** A VM can no longer start work on your other computers.
- **Lending the Linux app's browser pane** to a linked instance.
- **The VM desktop viewer in the Mac app.** Run `devvm desktop` in the project to open it.
- **The web's drag-and-drop stage canvas.** The web lists a workflow's stages, and the Mac app keeps its canvas.
- **Turning device sign-in back on for a copied profile.** Set a password on the first computer before you copy its profile to another.
- **Timings of agent runs and tools in error reports.** Errors are still sent if you allow it.

If a Mac ever ran the old Visor Web app, you can delete its leftover `dev.visor.desktop` items in Keychain Access.

### Install or upgrade

| For                             | New install                                                                                              | Upgrade                                                                                |
| ------------------------------- | -------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------- |
| Mac, Apple silicon and macOS 27 | `brew install --cask chadlefort/visor/visor`                                                             | `brew upgrade --cask visor`                                                            |
| Windows (WSL), x64              | [`Visor-Setup.exe`](https://visor.chadlefort.com/docs/install/windows/) in `Visor-0.5.0-windows-x64.zip` | Choose **Stop Visor and its agents** from the tray, then run the new `Visor-Setup.exe` |
| The terminal, on a Mac or Linux | `brew install --cask chadlefort/visor/visor-cli`                                                         | `brew upgrade --cask visor-cli && visor durable start`                                 |

Without Homebrew, use the files below: `Visor-0.5.0.dmg` for the Mac app, the `.deb`, `.rpm` or Arch package for Linux on x86-64, a `Visor-Terminal` file for the terminal, and `Visor-Frame-0.5.0.apk` for a photo frame. The [install docs](https://visor.chadlefort.com/docs/install/macos/) have the steps for each. Apple has notarized the Mac files, and every file has a `.sha256` beside it.

## 0.4.0

Work in a VM is safer and takes less setup. A VM uses the models you already set up in Visor without getting your logins, tickets get their own branch in the project's VM, and their commits come back by themselves. `visor chat` can print a reply for your scripts, and locks and garage doors wait for a yes when you ask by voice. Jira connects with an API token now, with no command-line tool.

**If you have tickets running in a VM, read this first.** Those from 0.3.0 can't carry on in 0.4.0. Commit and push their work before you update, then remove each one and start it again.

**If you use VMs,** run `devvm upgrade` too. Visor needs devvm 0.2.2 or newer now, and your VM chats and crons wait until you have it.

**If you use Jira,** paste an API token once in Settings, **Jira** after you update, or run setup again if you only use the terminal. Your board and stages stay.

Update all your computers and the iPhone app together, and reload any Visor tab you left open in a browser. A 0.3.0 app can turn off a cron's new report setting when it saves that cron, or fail to save it.

### VMs

- **Your models work in every VM.** You no longer sign in inside one. Visor on your computer asks the model for the VM's agent, so logins and API keys never go in. Antigravity isn't available in a VM. A council or subagent that names it uses the same Gemini model through your Google API key if you have one, and otherwise says what it used instead.
- **Tickets run inside the VM.** Each gets its own branch and folder in the project's VM, and many can share one. You approve, answer and review in Visor as before. Their commits come back to a matching branch on your computer by themselves.
- **Pick where work runs.** **This computer**, a VM the project has or **New VM** is beside the start button of chats and tickets, and **Edit project** sets it for the whole project. The first start in a project that has no choice yet asks you.
- **Your files stay yours.** A VM gets its own copy of the project. Visor asks once which ignored files to copy, such as `.env`. A change you make to one later goes to the VM by itself, and Visor never overwrites a file the agent changed.
- **See what's blocked.** A chat shows each site its VM couldn't reach, with an **Allow** button.
- **A VM can do less to your computer.** Its Git hooks don't run on it, it can't push over other branches, and it can't freeze Visor.
- **Deleting is careful.** Visor won't delete a VM that holds commits or changes you'd lose, and says what they are.

### Crons

- **A cron can show only its report.** Turn on **Show only the report** and each run's chat opens on what it wrote, with any voice notes, artifacts and pictures it made. The prompt, script output and tool calls fold into **Prompt and steps**. This replaces **Hide script output in the chat**, and crons that had that on switch over.
- **Run now says it's working.** It shows **Starting…** until the run begins, then whether it started, failed or had nothing to send. Pressing it again while a run is starting joins that run. The iPhone and Mac apps no longer give up on a script that takes longer than 30 seconds.

### Jira

- **Connect with your email and an API token** in setup or in Settings, **Jira**, on the web, Mac and iPhone. Visor no longer needs the `jira` command-line tool.
- **Agents use Jira through Visor.** They can read and search tickets, move their own ticket, and ask you before any other change. An agent in a VM reaches only its own ticket.

### Everywhere

- **`visor chat` works in scripts.** `visor chat -p "What changed?"` prints the reply and exits. Pipe text in, attach files with `@path`, pick a model with `--model`, and go on with a chat with `--continue` or `--resume`.
- **Locks, garage doors and alarms wait for a yes** when you ask by voice. Visor holds the call itself, whichever model you use.
- **Starting a chat is smoother in the Mac app.** The page fades into the chat instead of jumping, and your message stays where it is while the reply comes in, on the iPhone too.
- **Pushes wait for your reply.** After review feedback comes in, an agent's pushes stay held until you answer. Stopping it holds them again.
- **Loading looks like what's coming.** The Mac's editor, diffs, file tree and settings now fill in from an outline of the real page, as they do on the web.
- **Code has its theme's own colors again,** in the editor, chats and diffs.
- **Bring commits back answers in a small note** over the page instead of a line that pushed everything down.
- **Hold a key and it repeats** in the Mac app, so `e` or `j` moves on in Vim mode instead of opening the accent menu.
- **Smaller fixes on the Mac.** The map beside a chat no longer flickers as you scroll, rows stay the right color after you swipe back, clicking a row in Settings no longer draws a ring around it, and setup keeps its steps and buttons in place.
- **What failed recovers.** Many saves, links and restarts that got stuck after an error now try again or say what went wrong.
- **Chat mode follows Claude Code** when it moves a session to the background.

### Install or upgrade

| For                             | New install                                                                                              | Upgrade                                                                                |
| ------------------------------- | -------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------- |
| Mac, Apple silicon and macOS 27 | `brew install --cask chadlefort/visor/visor`                                                             | `brew upgrade --cask visor`                                                            |
| Windows (WSL), x64              | [`Visor-Setup.exe`](https://visor.chadlefort.com/docs/install/windows/) in `Visor-0.4.0-windows-x64.zip` | Choose **Stop Visor and its agents** from the tray, then run the new `Visor-Setup.exe` |
| The terminal, on a Mac or Linux | `brew install --cask chadlefort/visor/visor-cli`                                                         | `brew upgrade --cask visor-cli && visor durable start`                                 |

Without Homebrew, use the files below: `Visor-0.4.0.dmg` for the Mac app, the `.deb`, `.rpm` or Arch package for Linux on x86-64, a `Visor-Terminal` file for the terminal, and `Visor-Frame-0.4.0.apk` for a photo frame. The [install docs](https://visor.chadlefort.com/docs/install/macos/) have the steps for each. Apple has notarized the Mac files, and every file has a `.sha256` beside it.

## 0.3.0

Visor can update itself now, and all your linked machines with it. Agents show charts and small pages right in the chat. The Bot page shows what Visor did today and what comes next, the Mac app scrolls smoothly, and Usage counts what your agents spent outside Visor. Claude Code, Codex and other agents get more out of Visor's tools.

### Updating

- **Visor tells you when a new version is out.** From 0.3.0 on, the web and Mac apps show a message once per version, with a link to the release notes.
- **Update installs it.** Press it in that message or in **Settings**, **Advanced**. Visor downloads and checks the new version while your agents keep working, then restarts into it. It works for installs from Homebrew, the Windows app and the `Visor-Terminal` download. For a Linux package it gives you the command to copy, because that takes your password.
- **Update all does every linked machine.** They go one at a time, the one you're on last. **Settings**, **Instances** has a progress bar for each machine and says what it's doing, and a message tells you when all of them are done. One that fails keeps its old version and says why. A machine can only tell another to get the latest release. Each one gets it from GitHub itself and checks it.
- **0.3.0 itself is the last one you install by hand,** once on every machine.

### Bot and connectors

- **Bot opens on an overview.** It shows today's crons and heartbeat checks on a timeline, what they did, what runs next and what's connected. It's in the web app and the Mac app. With nothing connected yet, it says what you can connect.
- **Crons are a list.** Click a cron's name for its past runs.
- **Connectors open in a sheet** with Connect, Change and Disconnect. Beszel and Homepage are in **Settings**, **Home lab** now, and Immich is in **Settings**, **Frame**, under **Photos**. What you connected stays connected.
- **A cron can keep its script's output out of the chat.** Turn on **Hide script output in the chat** in the cron. The model still reads it, and you still see errors.

### In the Mac app

- **Scrolling is smooth.** Servers, Usage, pull requests and Jira tickets move at your screen's full rate, however many charts and tables are on them. Todos and the Chats sidebar take about a third of the work per frame they did, and a large diff less than half. The app also no longer stops for a moment after each scroll.
- **Keys scroll a page without a click first.** Use the arrows, Page Up, Page Down, Home and End, or `j` and `k` with Vim on. Hold one down to keep going.
- **A click no longer ends a terminal.** If you clicked something in the sidebar while a terminal had focus, the page took its place and the terminal ended. Now the page opens beside it or in another tab.
- **A row from another Mac opens the right page.** It could open the wrong tab or a blank page, and your tabs on that Mac could be gone. Now you land on the item and the tabs on both Macs stay.
- **The pane picker has ten tiles,** one per number key. Type to find the rest.
- **Permissions say what they're for, and that they're optional.** Screen Recording is on the list too, for screenshots you or your agents take. On macOS 27.3 you can let agents use only the apps you choose, and Visor's guide shows you where.
- **Text sizes match.** Fields, settings rows, popovers and page titles use the same few sizes, and icons look like the web app's.

### Everywhere

- **Agents show things right in the chat.** A chart, a diagram or a small page you can try shows up in the conversation itself, in the web, Mac and iPhone apps. Agents do it on their own when you'd rather see something than read about it, and you can ask for it. **Open** shows it full screen.
- **Agents get your todos, calendar and home right more often.** They know what day it is, can search your calendar by words, and no longer trip over small mistakes in how they ask. They work out sums in a script instead of guessing. The voice assistant is told to ask before it touches a lock, a garage door or an alarm.
- **Diagrams take your theme's colors,** and one that can't be drawn shows its source and says why.
- **Agents use web pages like you do.** They click and type with a real mouse and keyboard, so menus, editors, dropdowns and date fields work. A script can also work through a whole page in one go. They never click into another site's frame, and a click that got no answer isn't repeated.
- **Usage counts what you spent outside Visor.** The Usage page adds what Claude Code, Codex, Copilot's CLI and Pi used on their own, on every linked machine. Each one needs 0.3.0 for that, and the page names any that aren't counted.
- **Your own Copilot credits.** If your organization pays for Copilot, the Copilot card shows what you used this month, and its page charts it by day and model. Choose the organization in **Settings**, **Providers**, **GitHub Copilot**, **Usage from**. The `gh` login has to be allowed to read its billing. Visor asks GitHub only for your own credits.
- **Terminal chats follow custom folders.** Usage and the chats Visor reads from terminal panes respect `CLAUDE_CONFIG_DIR`, `CODEX_HOME` and `PI_CODING_AGENT_DIR`.
- **Usage goes back 7 or 30 days.** The 90-day range is gone.
- **Dismiss a PR once.** On linked instances with different Jira boards, a PR you dismissed on one stayed on the others. Update all of them for this, because 0.2.1 can't read the new dismissals.
- **Setup offers three skills,** the ones Visor's default workflow uses. Linking the `visor` command installs the skill for it. Visor no longer updates its `agent-desktop` and `gh-stack` skills. Copies you installed stay in your skills folder, and you can delete them.
- **The eye on Home stands on its own.** The dots around it are gone, because they slid over the ones in the background when you scrolled.
- **Fields are the size of the text around them** in the web and Mac apps.
- **Chat titles stay readable** in a laptop-sized window of the web app. Badges beside a title could squeeze it down to two letters. Now the links go on a line of their own.
- **Links and selected items use your theme's accent color** in the web app. Many were teal in every theme.
- **A tool's full-screen output opens on top.** It opened behind a full-screen terminal in the web app, where you couldn't see it.
- **Some fields no longer make an iPhone zoom in** when you tap them in the browser.

### Visor's tools in any agent

Visor's MCP server was built for Antigravity. Now Claude Code, Codex and other agents get as much out of it.

- **Slow tools finish.** Claude Code gave up on a tool that took more than a minute, like a long script. Visor now answers right away and says it's still working. Agents that support MCP tasks can do other work until the result is in.
- **Agents hear back from the chats they start.** An agent with an `automation` token could start a chat in Visor but never saw what it answered. The new `chat_answer` tool waits for the chat and returns its answer, and it reads your crons' runs too.
- **Agents know how to use the tools.** Visor gives them short guides to working on a web page or a device, and to starting chats, crons and scripts. In Claude Code 2.1.331 and later they are `/visor:screens` and `/visor:automation`. Your own skills stay in Visor.
- **Removing a client stops its work too.** A script or browser step it had started used to run on.
- **The shared `.local` address speaks the new MCP spec.** Agents elsewhere on your network used to fall back to the 2025 one.
- **Turning a tool off takes effect right away.** An agent that listens for changes hears about it, with no reconnect.

If you connected Codex before, run `visor mcp connect codex` again. It stopped Visor's tools after 60 seconds, and connecting again raises that limit. It also keeps the access you gave Codex, which it used to reset to `act`, and what you set for Visor in its `config.toml`, such as tools you turned off. If you connected Pi, run `visor mcp connect pi` again too, so it hears when you turn a tool on or off.

### Install or upgrade

| For                             | New install                                                                                              | Upgrade                                                                                |
| ------------------------------- | -------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------- |
| Mac, Apple silicon and macOS 27 | `brew install --cask chadlefort/visor/visor`                                                             | `brew upgrade --cask visor`                                                            |
| Windows (WSL), x64              | [`Visor-Setup.exe`](https://visor.chadlefort.com/docs/install/windows/) in `Visor-0.3.0-windows-x64.zip` | Choose **Stop Visor and its agents** from the tray, then run the new `Visor-Setup.exe` |
| The terminal, on a Mac or Linux | `brew install --cask chadlefort/visor/visor-cli`                                                         | `brew upgrade --cask visor-cli && visor durable start`                                 |

Without Homebrew, use the files below: `Visor-0.3.0.dmg` for the Mac app, the `.deb`, `.rpm` or Arch package for Linux on x86-64, a `Visor-Terminal` file for the terminal, and `Visor-Frame-0.3.0.apk` for a photo frame. The [install docs](https://visor.chadlefort.com/docs/install/macos/) have the steps for each. Apple has notarized the Mac files, and every file has a `.sha256` beside it.

After updating, reload the Visor tabs you left open and restart the terminal app. An open one from 0.2.1 can stop updating **Needs you** and the sidebar.

Update a Mac app that connects to another Visor along with it. One still on 0.2.1 opens a device pane whenever an agent presses a key on a web page.

## 0.2.1

This release fixes what got in the way when setting up 0.2.0 on a Windows PC. Most of it helps a new install on a Mac or Linux too.

- **The newest Claude models are there from the start.** A new install only listed older ones, up to Opus 5.5. Visor now asks your Claude Code which models it has, so Opus 5.6, Fable 5.2, Sonnet 5.6 and Haiku 5.5 show up in setup.
- **Continue saves your password.** If you typed one in setup and clicked **Continue** instead of **Set password**, Visor dropped it without saying so. Sharing on your network then failed, because it needs a password.
- **Skills you linked yourself count as installed.** Setup said it couldn't read them and asked you to move them aside. Now it leaves a symlink alone, and tells you if it leads to a folder without a skill.
- **Link works from either machine.** Clicking **Link** beside a Visor that's in a group already gave an error, and its advice would have broken up the group. Now this one asks to join that group, and both screens say who joins whom. Update both machines first.
- **Linked instances show up right away on Windows.** The app only read the list when it started. It also shows the name you gave the instance now, not the distro's.
- **Visor opens at full size.** The window fills your screen instead of opening small. The Mac app does that the first time and then remembers the size you leave it at, which it didn't before.
- **Windows has an installer that asks nothing.** `Visor-0.2.1-windows-x64-silent.exe` installs or updates Visor from a script, with no window to close. Setup is still the one to use by hand.
- **The Visor CLI card is gone from setup.** In Settings, Projects, it only shows up if you pointed Visor at your own `visor`, or if something is wrong with the one it uses.
- **The terminal says why it can't read your usage.** It said "Unknown error" even when you only had to sign in again or install the provider's CLI.
- **Windows has a badge.** Pick it for a linked Visor in Settings, Instances.

### Install or upgrade

| For                             | New install                                                                                              | Upgrade                                                                                |
| ------------------------------- | -------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------- |
| Mac, Apple silicon and macOS 27 | `brew install --cask chadlefort/visor/visor`                                                             | `brew upgrade --cask visor`                                                            |
| Windows (WSL), x64              | [`Visor-Setup.exe`](https://visor.chadlefort.com/docs/install/windows/) in `Visor-0.2.1-windows-x64.zip` | Choose **Stop Visor and its agents** from the tray, then run the new `Visor-Setup.exe` |
| The terminal, on a Mac or Linux | `brew install --cask chadlefort/visor/visor-cli`                                                         | `brew upgrade --cask visor-cli && visor durable start`                                 |

Without Homebrew, use the files below: `Visor-0.2.1.dmg` for the Mac app, the `.deb`, `.rpm` or Arch package for Linux on x86-64, a `Visor-Terminal` file for the terminal, and `Visor-Frame-0.2.1.apk` for a photo frame. The [install docs](https://visor.chadlefort.com/docs/install/macos/) have the steps for each. Apple has notarized the Mac files, and every file has a `.sha256` beside it.

## 0.2.0

Visor runs on Windows now, the web app splits into panes, and terminals scroll the way Ghostty does. It also has the fixes that were meant for 0.1.2, which never came out.

### Visor on Windows (WSL)

The window is a Windows app. Visor itself, your agents and your projects are in a Linux distro in WSL, much like Visual Studio Code does it. If you don't have WSL or a distro, the app installs them for you and asks before each step.

- **Your distro, your tools.** Agents use the `gh`, Claude Code and `git` you have in the distro. With more than one distro, pick where Visor runs, and switch later from the tray.
- **Your phone gets in too.** WSL isn't on your home network by default. **Connect to your network** in Settings changes that for you and tells you first what it changes.
- **The Windows files aren't signed.** Windows warns about that when you open Setup. The [install page](https://visor.chadlefort.com/docs/install/windows/) shows how to check the download and what to click.

### Panes and tabs in the web app

- **Up to nine panes in a tab.** Put chats, terminals, Rex windows and pages side by side, and drag them where you want them. ⌘\ opens one on the right, or Ctrl+\ off a Mac. The Linux and Windows apps have them too.
- **Tabs keep more sets of panes open.** ⌘1 to ⌘9 go to a tab in the Mac app, and Ctrl+1 to Ctrl+9 in the Linux and Windows apps. Those keys used to go to a page.
- **Two panes on an iPhone,** and up to four on an iPhone Duo. Hold a page's title to open one.

### Everywhere else

- **Terminals scroll smoothly,** and as far per swipe as Ghostty does, in the web and Mac apps. Clicks reach the program in the terminal, and ⌘-click or Ctrl+click opens a link or a file.
- **No title bar on Linux and Windows.** Visor draws its own window buttons in your theme's colors, with a ☰ menu beside the logo.
- **The app's icon wears your theme's colors,** in the Mac's Dock and on Windows. After the upgrade, macOS can say that Visor added a Dock Tile extension. That's what changes the icon while Visor is closed.
- **Help opens the docs,** from every app.

### Fixes

- **Your password works the first time in Chrome and Edge.** The right password could put you back on the sign-in form, and you had to type it again.
- **The Mac app's notifications stay connected.** The app kept dropping its connection for them and opening it again.
- **Codex chats get their titles.** Ones you started in a terminal could show up without one.
- **Terminals come back whole in the Mac app.** After you looked at a chat, a terminal could redraw only some of its rows.
- **The login item is called Visor.** If the terminal version starts at login on your Mac, macOS listed it as "bun". It's renamed when Visor restarts after the upgrade, and the next login asks once if you want to open Visor. Click **Open**.
- **Setup sees more GitHub sign-ins.** With an older `gh`, like the one in Ubuntu 24.04, it said you weren't signed in when you were.
- **Setup knows when you can't chat yet.** If your only sign-in was for making pictures, the Mac app and the terminal treated it as a model you can chat with.
- **Visor starts when your clock jumps.** On a computer with the wrong time, it could give up on starting or refuse the sign-in it had just made.

### Install or upgrade

| For                             | New install                                                                                              | Upgrade                                                |
| ------------------------------- | -------------------------------------------------------------------------------------------------------- | ------------------------------------------------------ |
| Mac, Apple silicon and macOS 27 | `brew install --cask chadlefort/visor/visor`                                                             | `brew upgrade --cask visor`                            |
| Windows (WSL), x64              | [`Visor-Setup.exe`](https://visor.chadlefort.com/docs/install/windows/) in `Visor-0.2.0-windows-x64.zip` | New in this version                                    |
| The terminal, on a Mac or Linux | `brew install --cask chadlefort/visor/visor-cli`                                                         | `brew upgrade --cask visor-cli && visor durable start` |

Without Homebrew, use the files below: `Visor-0.2.0.dmg` for the Mac app, the `.deb`, `.rpm` or Arch package for Linux on x86-64, a `Visor-Terminal` file for the terminal, and `Visor-Frame-0.2.0.apk` for a photo frame. The [install docs](https://visor.chadlefort.com/docs/install/macos/) have the steps for each. Apple has notarized the Mac files, and every file has a `.sha256` beside it.

## 0.1.1

This release fixes what got in the way when setting up 0.1.0 from scratch, on a clean Mac and on Linux. If you already use Visor in the terminal, the upgrade fix below is the one to get.

- **Visor starts with bash.** On a Mac whose login shell is bash, 0.1.0 couldn't start at all.
- **Every provider is there.** The downloads left out xAI, OpenRouter, Fireworks, Vercel AI Gateway and OpenCode Go. Setup and Settings now list them all.
- **Claude Code has a Sign in button.** It shows the commands to install it and sign in, and checks again when you're done.
- **Upgrades reach the running Visor.** After a Homebrew upgrade, the terminal version kept running the old one, and could stop starting at login.
- **The terminal looks right in Apple's Terminal.** Setup offers JetBrains Mono with the icons Visor uses. In terminals that show images, like Ghostty and Kitty, setup's eye is now a picture too.
- **The Mac app starts out solid.** To let the desktop show through, use Window opacity and Glass, which setup now has under the themes. If you never changed them in 0.1.0, the upgrade makes your window solid too.
- **Visor comes back to the front** after you allow a permission in the Mac app's setup.
- **The Mac app's menu bar panel is whole again.** It opened with its contents cut off, so you couldn't see what needs you or what's running.
- **Swiping back and forward in the Mac app stutters less,** most of all on the calendar.
- **On Linux,** setup shows install commands for your package manager, and the folder picker opens in your home folder.

Visor now runs on Pi 1.12.

### Install or upgrade

| For                             | New install                                      | Upgrade                                                |
| ------------------------------- | ------------------------------------------------ | ------------------------------------------------------ |
| Mac, Apple silicon and macOS 27 | `brew install --cask chadlefort/visor/visor`     | `brew upgrade --cask visor`                            |
| The terminal, on a Mac or Linux | `brew install --cask chadlefort/visor/visor-cli` | `brew upgrade --cask visor-cli && visor durable start` |

Without Homebrew, use the files below: `Visor-0.1.1.dmg` for the Mac app, the `.deb`, `.rpm` or Arch package for Linux on x86-64, a `Visor-Terminal` file for the terminal, and `Visor-Frame-0.1.1.apk` for a photo frame. The [install docs](https://visor.chadlefort.com/docs/install/macos/) have the steps for each. Apple has notarized the Mac files, and every file has a `.sha256` beside it.

## 0.1.0

This is the first public release of Visor, the app I use every day to work with coding agents side by side.

You give it a ticket or a task, and one conversation takes it from research to a green pull request. You approve each stage, or turn on Auto and it runs until it needs you. It uses the model accounts you already have, such as Claude, ChatGPT or GitHub Copilot.

A few things to try first:

- **Panes.** In the Mac app, chats, files, terminals and the browser split one window however you like.
- **Needs you.** Every question, approval and blocker lands in one list at the top of the sidebar. Answer it there and it clears.
- **Orchestrate.** A chat can split big work into runs on the models and machines you pick, and you steer them all from that chat.
- **VMs.** With [devvm](https://devvm.dev) installed, a chat gets its own Linux VM and its own copy of the project.
- **The terminal.** `visor` opens the same chats in a terminal, also on a server without a screen.

There's also a code editor, GitHub and Jira pages, crons, and a dashboard for an old Android photo frame. The [docs](https://visor.chadlefort.com/docs/) cover the rest.

In a workflow, Visor stops agents from merging a pull request, pushing the default branch or deploying. Merging is yours to do. Antigravity models run their own shell, and [these limits don't cover it](https://visor.chadlefort.com/docs/connect/models/#antigravity).

### Install

| For                                | Get                                                                                                                                                             |
| ---------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Mac, Apple silicon and macOS 27    | `brew install --cask chadlefort/visor/visor`, or `Visor-0.1.0.dmg` ([steps](https://visor.chadlefort.com/docs/install/macos/))                                  |
| Linux on x86-64                    | The `.deb`, `.rpm` or Arch package ([steps](https://visor.chadlefort.com/docs/install/linux/))                                                                  |
| The terminal, on a Mac or Linux    | `brew install --cask chadlefort/visor/visor-cli`, or the `Visor-Terminal` file for your computer ([steps](https://visor.chadlefort.com/docs/install/terminal/)) |
| VMs                                | Nothing. Visor downloads the Linux `Visor-Terminal` file itself the first time a chat starts in a VM                                                            |
| An Android photo frame on the wall | `Visor-Frame-0.1.0.apk` ([steps](https://visor.chadlefort.com/docs/frame/overview/#install-the-app))                                                            |

Apple has notarized the Mac files, and every file has a `.sha256` beside it. You need `git`. Visor asks for the rest when you first open it.

This is an early version and there are probably bugs. If you find one, please [open an issue](https://github.com/ChadLefort/visor/issues). I want to fix it.
