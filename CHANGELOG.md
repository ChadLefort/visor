# Changelog

Each version's section becomes its GitHub release notes, so write it for the people installing it.

## Unreleased

Pi is now Visor, and its CLI, `pid`, is now `visor`. Visor reads only its new names, so an existing install has to move its profile and a few other things over once before the new version starts. Read [Upgrading from 0.2.0](#upgrading-from-020) before you update.

### Upgrading from 0.2.0

Nothing falls back to the old names. Do this once on each machine, before starting the new version:

1. Stop the old backend and quit the app. From a checkout, run `bun run backend:stop`. On a Mac, unload the old login agents with `launchctl bootout gui/$(id -u)/dev.durable.desktop.backend` and `launchctl bootout gui/$(id -u)/dev.durable.backend`. On Linux, run `systemctl --user stop pi-durable.service`, and `pi-durable-chrome.service` if you have it.
2. Back up `~/.config/pi-durable/state.sqlite`, with its `-wal` and `-shm` files.
3. Move the profile and the CLI's folders. Move them rather than copying: this device's sign-in is tied to the database file.

   ```sh
   mv ~/.config/pi-durable ~/.config/visor
   [ -d ~/.config/visor/cl ] && mv ~/.config/visor/cl ~/.config/visor/personal
   [ -d ~/.cache/pi-durable ] && mv ~/.cache/pi-durable ~/.cache/visor
   ```

   If you share over the LAN, rename `pi-durable.pem` and `pi-durable-key.pem` in `~/.config/visor/credentials/tls` to `visor.pem` and `visor-key.pem`. Move a headless Chrome profile from `~/.local/share/pi-durable` to `~/.local/share/visor`, so the sandbox still hides it from agents.

4. Update what Visor stored. The new version won't start until the settings marker in the database says `visor/file-settings`:

   ```sh
   sqlite3 ~/.config/visor/state.sqlite "UPDATE durable_settings SET value = replace(value, '\"pi-durable/file-settings\"', '\"visor/file-settings\"')"
   ```

   Chats, projects, worktrees, crons and linked instances also store absolute paths and addresses. Replace `/.config/pi-durable/` with `/.config/visor/`, along with any checkout folder or host name you changed, in `state.sqlite` and in `config.json`, `managed-ports.json` and `desktop-editor.json` in the profile. Remove `~/.config/visor/runtime/backend.json`, which the backend writes again.

5. Rename environment variables. Every `PI_*` and `PI_DURABLE_*` variable Visor reads is now `VISOR_*`, like `VISOR_DATABASE` and `VISOR_LOG_LEVEL`. `PI_EDITION` is now `VISOR_CLI`. Look in your shell profile, `.env` files and service units. Cron pre-run scripts get `VISOR_CRON_AT`, `VISOR_CRON_MANUAL` and `VISOR_SCRIPTS` in place of the `PI_DURABLE_` ones. The Pi coding agent's own variables, like `PI_CODING_AGENT_DIR`, keep their names.
6. Enroll this device again. From a checkout, `bun run setup` does it when it finds no credential for the moved database. Then delete the old file it replaced in `~/.config/visor/credentials`.
7. Set the service up again. From a checkout, run `bun run setup --service` with your `--hostname`, which is now `visor.local` or `visor-<host>.local`. It writes `dev.visor.backend` on a Mac or `visor.service` on Linux. Delete the old `dev.durable.*` LaunchAgents and `pi-durable*.service` units. The app now lives in `apps/app` and the CLI in `apps/cli`, so the service runs from `apps/app`. Source `apps/cli/bin/visor-wrapper.sh` in your shell in place of the old `pid` wrapper, and link the terminal `visor` again: delete `~/.local/bin/visor` if it points at the checkout's old `cli/visor/dist/visor`, then run `bun run cli:build` and `bun run cli:install`.
8. Install the new Mac app. Its bundle id is `dev.visor.desktop`, so it starts with its own window state, preferences and embedded browser sign-ins, and macOS asks again for notifications, the microphone, Accessibility and Screen Recording. Delete the old Pi app and its privacy entries once Visor works.
9. Sign in again in every browser and on phones. Reinstall phone web apps from the new address and turn their notifications back on. Each browser's layout, editor and filter preferences start from their defaults once.
10. Pair the Chrome extension again with a new connection code from Settings. Old `pi-extension:` codes are refused. In Home Assistant, remove the `pi_durable` integration and its `custom_components/pi_durable` folder. Copy in `apps/app/src/server/home-assistant/integration/custom_components/visor`, restart Home Assistant and add the Visor integration with a new setup code.
11. Update every linked instance before linking them again. Instances now identify themselves under Visor's name, so an updated machine can't reach one that isn't.
12. Visor's pre-push hook now lives in each worktree's `visor-hooks` folder, which agents can't change. In worktrees prepared before the update, move the `pi-durable-hooks` folder in the worktree's git folder to `visor-hooks` and point the worktree's `core.hooksPath` at it with `git config --worktree`. If you moved a checkout, run `git worktree repair` in it.

Some stored names keep `durable` or `pi`, like the database's `durable_*` tables, the `pi` calendar, the `pi.workspace` labels on existing dev containers and `visor durable`, the command that runs the backend. They aren't left over by mistake.

### Visor

- Pi is Visor now, and Sentinel is its mark: in the app, on the sign-in page, in the Mac and iPhone icons, in the title bar and in the loader. Sign-in shows Sentinel reading your name as you type it, and the Mac icon fills its tile like the iPhone's.
- The desktop app and an installed web app open with a short launch intro of Sentinel. A browser tab opens straight to the page.
- A new chat's greeting is bigger and types itself out with Sentinel reading along, and Home fades in.
- Visor's internal names say Visor too. The profile is `~/.config/visor`, environment variables start with `VISOR_`, the Mac app is `dev.visor.desktop`, the Linux service is `visor.service`, LAN sharing answers at `visor.local` and the Home Assistant integration's domain is `visor`. Nothing reads the old names, so follow [Upgrading from 0.2.0](#upgrading-from-020) once when you update.
- Bot, Voice can speak as HAL 9000 as well as GLaDOS, in every spoken reply, Listen, voice notes and Discord replies, with a preview of the one you pick. HAL's voice downloads the first time Visor speaks in it and is checked against its published checksum. GLaDOS stays the default.

### Conversations

- Archive a chat or ticket from its right-click menu, the toolbar's More menu or Space `a`, and archive selected rows together. Archived conversations leave Needs you, Working and the other lists and send no notifications. They wait in a folded Archived section at the bottom of the sidebar with Unarchive, and search still finds them. A new answer, error, approval or blocker brings one back. Visor also archives a chat once its ticket reaches a release or done status, its PR merges or its cron run finishes cleanly, leaving pinned chats and chats waiting on you alone.
- A message you send while the agent is working shows Send now and Cancel until the agent reads it. Send now interrupts the response and sends it, and Send all now sends several waiting messages together, in order. Cancel puts the message's text and images back in the message box.
- Option+S, or Alt+S off macOS, stashes the draft with its chips, images and files so you can send something else. It comes back once that message goes, or when you press the key again. Each conversation keeps one stash, through reloads, and Settings, Keyboard changes the key.
- The `/` menu has more commands, like `/model`, `/fast`, `/copy`, `/context`, `/diff`, `/fork`, `/resume`, `/keys`, `/progress` and `/new`.
- Review has its own section in a conversation's progress area. Each progress section has an X to hide it, and `/progress` shows them again. Review threads show avatars and move between the code and the chat.
- Working chats and tickets show an animated pet in place of a spinner: Clawd for Claude, a buddy for Codex and a helmeted pet for Copilot. Settings, Appearance, Working pets turns them off on a device.
- On Apple silicon Macs, agents in chats can see and use any Mac app through the bundled `agent-desktop` and its skill, once Visor has Accessibility access. Settings shows that permission. It stays out of tickets and tasks.
- The command palette searches Jira and GitHub too.
- Select several rows in a sidebar list with Shift or Command-click and act on them together, like removing them.
- The context meter counts with the provider's own figure from the latest reply, plus an estimate of what came after, and still counts when the context holds images.
- Start a fresh subagent from the `@` menu with a named global or project agent, or use `@subagent` for a general helper. Leading mentions ask the agent to delegate in the background, and a model mention overrides the agent's own model. Existing subagent mentions still steer them.
- Settings, Tools, skills and MCP has an Agents directory beside Skills directory. Global and project agents are offered together, with project definitions taking priority, and directory changes need no restart.
- Type `!` in an empty conversation composer to run a shell command in that conversation's folder and execution environment. Bash highlighting and a mode badge show what you are writing. Commands stream into your transcript with collapsible output, an exit code, duration and Stop. They work alongside the agent without starting or interrupting its response. Their results enter the agent's context by default; `!!` or the badge keeps them private from the agent. Entries survive reloads and restarts, and phones have a button to leave shell mode.

- Type `@` in the message box to mention a linked instance, a model, one of the conversation's subagents or a file. Each shows as a chip in the text and in sent messages: an instance with its badge, a model with its provider's mark, name and thinking level, a subagent with its status, and a file with its type icon.
- Starting a message with a model switches the conversation to it, at the thinking level you pick, and the transcript notes the switch. A model anywhere else is named for the agent, like "use @anthropic/claude-sonnet-5-5 subagents for this".
- Mention an instance, like "@server use @anthropic/claude-opus-5-5:high to run the migration audit", and Visor starts a chat there as the message is sent, on that model or the instance's own default, in its project of the same repository when it has one. The chat gets your words, with the other mentions as plain names, so its agent doesn't act on them again. A card opens the chat, each answer and each time it needs you comes back as a report, and a chat that couldn't start says why, with a retry.
- Starting a message with a subagent sends it to that subagent.
- The `@` menu is plainer, with names, scopes and descriptions lined up. On a phone, the `@` and `/` menus fit the screen, scroll without picking anything and pick with a tap.
- Agents can start chats on linked instances and run subagents on a named model from plain words too. `start_chat` takes an instance and a model, and `delegate` takes a model that wins over an agent's own. Their instructions say which model the conversation runs on, first in the list of models.
- A file you mention goes with the message while its chip stays in the text. Sent messages show the file as a chip that opens it in Code, instead of its contents.
- Every Markdown box has Vim keys when Vim mode is on, the same as the message box.
- With Vim mode on, `Ctrl-O` and `Ctrl-I` go back and forward through pages. `H` and `L` pick the previous and next tab where a page or pane has tabs, and go back and forward where it has none.
- Agents start with fewer tools in their prompt: the browser tools and chat search load when an agent asks for them, and Settings marks these tools On demand. The four Home Assistant tools are one on-demand `home_assistant` tool, so a setting that turned one of them off no longer applies. Image generation, voice notes, linked planning context and `tidy_up` load on demand too.
- The Todos panel above a conversation is now Checklist, and agents keep it with a `checklist` tool, so it isn't mistaken for your to-dos.
- The context popup in the status line shows what's using the context: the instructions and each of their sections, the tools offered and the conversation. Settings shows about how many tokens each tool and skill adds.
- Open a tool call's output full screen with the button in its corner. A running command keeps updating there.
- The instance picker shares a row with search and filters, showing the system's name, so the sidebar loses a row and the name stays put as Needs you changes.
- The terminal no longer fills with stray symbols after it's resized, like going full screen.
- Notifications for local tasks and chats use their name instead of a long generated ID.
- Markdown renders with a smaller, faster renderer, and GitHub's HTML is still cleaned before it shows. A few rarely used forms show as plain text for now: headings underlined with `===`, code indented without fences, two spaces for a line break, and `www.` or email addresses as links.
- Reading a skill's `SKILL.md` no longer blanks the conversation while it loads.
- Sidebars use Compact rows by default. Settings, Appearance still switches to Comfortable.
- Agents can use this machine's iOS simulators and Android emulators: they list and boot devices, take screenshots, and tap, swipe, type and press buttons. The browser tools do it, renamed from `chrome_` to `screen_` since they cover both; a tool switched off under its old name stays off.
- Agents can screenshot pages in their own browser with `screen_screenshot`, so they check layouts without falling back to Playwright scripts. They can save a screenshot to a file too, to show it in an artifact. Their browser opens `file://` pages, so they can preview a page they wrote, except in a sandboxed cron.
- In Visor's browser, one snapshot serves several clicks and fills on the same page, and these actions run one at a time. Credential fills take any `_EMAIL`, `_PASSWORD` or `_USERNAME` key in `.env.agent.local`, work on `.localhost` dev hosts and say why one failed.
- An agent whose browser pane doesn't appear, as when its chat isn't open in the Visor window, browses in the configured Chrome instead of failing, and the next try asks for a fresh pane.
- A failed worktree prepare no longer locks the conversation into its runtime: Visor removes what a failed container prepare started, and the agent can try again on the host or in a container. `managed exec` runs a host worktree's command in its checkout instead of refusing.
- The workflow guard refuses less. In chats and a ticket's stages after Branch, agents run `psql`, `docker` and `curl` however they need to, modifying records included. Read-only stages can write scratch output to the temporary folder, read databases with `psql -c`, list containers with `docker ps` and fetch with plain `curl`. A `for` loop over plain words is read word by word. Merges, deploys, default-branch pushes and Jira changes stay blocked as before.
- An agent reading a large image file gets it shrunk to fit instead of an error.
- A failed dev container command says what went wrong: the error ends with Docker's last lines and points at `managed-container.log` for the rest, with credentials taken out, instead of withholding the output.
- In a dev container workspace, agents run `managed status`, `start` and `stop` themselves, on the host, instead of asking you to. They can also free a port when you ask them to.
- On Linux, a container command that's stopped, or whose connection drops, no longer keeps running inside the container.
- A chat a ticket's agent started can move that Jira ticket when you ask, like "we're done, move it to In Review". It still never comments on the ticket or changes anything else there.
- Agents read Jira in any stage under every name jira-cli gives a read, like `jira issue show`, `search` or `ls`, and can ask any jira command for `--help`. Changing Jira still waits for Publish, where only moving the ticket is allowed.
- Artifacts have no size or count limit, every version stays, and their pages can load scripts, styles, fonts, images and media from any https address and talk to https servers, so an interactive page can use whatever libraries it needs. They still run on a sandboxed origin that can't act as you in Visor. Agents can publish a file they wrote instead of passing the page inline, and pictures the page names on disk, like screenshots, are embedded. `create_artifact` still asks for a viewport tag so pages read well on phones.
- When an agent ends a turn with a choice, like which approach to take, it can offer a few replies as buttons above the composer. Click one to send it as your reply, or type your own. They go once the conversation moves on.
- A new chat outside a project opens on Home: the greeting, the weather from Home Assistant, and cards for what needs you, the rest of today and open to-dos, each with its icon. Empty cards stay in place with a quiet line, and Calendar or To-dos turned off in Settings, Sidebar takes its card away.
- `/btw <question>` opens a side chat in a drawer beside the conversation, with this conversation as background, without adding anything to it. Code and pull request comments can open one too, and Code's Side chats button, or Space `a s`, brings a closed one back.
- Rename a chat in a small box over its title, from its menu, More or the palette. Enter saves; Escape or clicking away keeps the old name.
- Agents in sandboxed commands see only plain environment variables, not API keys, tokens or passwords.
- Every worktree Visor prepares gets a pre-push hook that refuses a push to the default branch, however it's written, before running the repository's own hook.
- Agents reading a web page no longer get its hidden text or `noscript` fallbacks.
- Images keep their real type when sent to Anthropic, and a failed provider response shows its error in the conversation.
- Saving to the agent's memory stops with an error when a memory file can't be read, instead of writing over what it couldn't see.

### Browser and devices

- The browser pane's width is one setting shared by every conversation, and it's remembered after a reload.
- The browser pane's Open in your browser button opens the page in your default browser, which plays media the pane can't. The pane's toolbar tooltips open upward, clear of the page.
- The browser pane hides itself when it should, so a page no longer stays drawn over the next one after a reload or a switch of instance. Each new tab starts with an empty back history, and a page that closes itself closes its tab.
- Agents' browser snapshots are compact lines with element numbers, and big pages work.
- A device panel shows an iOS simulator or Android emulator beside a chat or ticket, from the phone button beside the browser button. Tap, swipe, type, go Home, rotate and take screenshots, and boot or shut a device down. It needs Xcode or the Android SDK, and Settings, This Mac, Simulators shows what Visor found. Phones don't offer it.
- The device panel loads in a phone-shaped frame, resizes like the browser pane and keeps the width and open panels it had before this update.

### Dev containers

- Start offers Host or Dev container beside each Jira ticket and Board task, and a chat picks one in its details before its worktree is prepared. The choice stays once the worktree exists, and the sidebar shows it as an icon.
- Each worktree's services get real addresses through one shared proxy, shown as links in the conversation's header and its details. Host services keep a localhost address beside it.
- A host worktree running its client offers Open on phone in its links and details, which starts local network access and shows the addresses to open on your phone.
- A dev container gets your setup files, a copy of your local development database and your npm registry logins, kept in memory. Its test users are ready on every start, and the agent is told how to sign in.
- Agents can restart their worktree's managed services, and prepare a dev container worktree when you ask them to.

### Mobile diffs

- Safari no longer inflates code text near the bottom of a virtualized diff, keeping the final lines reachable. Normal pinch zoom remains available.
- The final collapsed file row stays fully visible when the list has room.

### Conversation input

- Automatic word replacement is off. Spellcheck, Markdown, and completion remain available.
- The editable content fills the input's minimum height, so the blank bottom area can receive text focus.

### Chrome extension

- The popup shows one connection line, "This tab (site) → conversation · instance", and its footer names the instance it's paired with, or says it's offline.
- With agent control on, the popup names the conversation and site the agent can act on, the toolbar badge reads Ctrl instead of Visor, and the conversation's heading in Visor shows a chip with the Chrome logo and the site. The chip comes and goes the moment control starts or ends, without Visor checking every few seconds.
- Tab reaches the conversation list before you choose one, and the agent control switch's focus ring no longer covers its label.
- The capture buttons sit with their "not redacted" warning and say Capturing… while they work, with the result right under them. Agent control has its own section below.
- Chrome's own pages and tabs that closed or moved to another site get a plain explanation instead of a disabled picker and a red error. The instance menu says Offline and Not checked in words, not just with a colored dot.
- If the popup can't check its pairing, Reconnect forgets it so you can paste a new code. Disconnect is a labeled button, and when Visor can't revoke access it says to revoke it in Settings.
- The popup uses the app's 16px text and follows the system's light or dark mode. It's also smaller, loading Visor's base styles without the app's stylesheet, pet animations or icon font.
- When several Visor windows are open, the popup asks which one to use, named by its conversation or instance. Revoking a connection also ends its agent control.
- "Connection code" is the one name for the code in the popup, its errors and Settings. Settings lists connected extensions by when they connected and keeps Revoke on the row on phones.

### Needs you

- Needs you also lists Jira handoffs, your PRs and review requests after the agents' rows. Review requests on a PR that's already approved stay out of Needs you, since one approval is enough. A ticket that passed QA and came back to you says Merge PR when its PRs are approved, passing and mergeable, or what's blocking the merge. Tickets ready for Testing, PRs with failing checks, conflicts or changes requested, and PRs ready to merge show too. Each ticket gets one row that says why and opens the issue or PR.
- Needs you shows seven rows at a time, with Show more for the rest.
- Needs you leads with what can't wait: an event within its reminder, today's all-day events and to-dos that came due. Visor notifies once at each event's reminder and as each to-do comes due. Rows lead with what's coming and the title, with the time, calendar and reminder on hover, and open the event in Calendar or the to-do in To-dos. Home leads with them too, with the time.
- Reminders show as Mac app notifications, even while the app is in front, since phones get nothing then, and as Web Push on phones and browsers with the bell on. A browser without Web Push shows them while Visor is open. Clicking one opens the event or to-do.
- Settings, Notifications has a default event reminder, 15 minutes before unless you pick another, and switches for event and to-do reminders on every device. None of them needs a restart.
- Between linked instances, only the leading one sends Home Assistant reminders, so a shared home doesn't remind twice.
- Jira's sidebar keeps My tickets for your other active tickets, says what each waits on, and leaves completed work to search and the status filter.
- GitHub's sidebar leaves PRs that Needs you already shows to it, including review requests and a ticket's PRs, until you search or choose a filter. The PR you have open stays.
- Phones get no push for the conversation you have open on any device, or from an instance whose desktop app is in front.

### To-dos and calendar

- To-dos has its own page. Type into What needs doing? to add one, with optional notes, a due date, a repeat and links to conversations and web pages. To-dos are grouped by when they're due, show live chats on their rows and reorder by dragging. They're separate from Board cards.
- Calendar shows Visor's own events beside the ones below, in month, week, agenda and phone views. On a desktop, Month and Week list the chosen day beside the grid, and Hide day panel gives the grid the whole width. Jump to date is a date picker, and phones get a month of dots.
- To-dos and events open in one editable dialog with chips for their properties. Do with an agent starts work from one, which links back to it, and an event's agents move with the event. Chats linked to a to-do, event or schedule are kept when old chats are cleared out.
- Links in an event's description open safely and show where they really go. An agent given an event gets a Google invite as plain text, with its links written out.
- The calendar's key hides kinds of event and single crons, and busy crons fold into one chip.
- Each calendar has its own color and icon, guessed from its name, like a cake for birthdays, in Calendar and in Needs you. A source you hid before stays hidden until you show it again.
- With Home Assistant connected, Calendar shows every one of its calendars beside Visor's own events, in month, week, agenda and phone views. They're read-only and name their calendar. Selecting one shows its time, place and notes, with Do with an agent to start a chat about it.
- A Home Assistant calendar that can't be read is named above the calendar, and Visor's own events still show.
- With Google connected, Calendar shows every calendar the agent's Google account sees, its own and any shared with it. They open read-only, with Open in Google Calendar, Do with an agent and Remind me. A Google calendar that can't be read is named, and the rest still show.
- The event and to-do dialogs say what's missing only once you change something, rather than as soon as they open.
- A new event's Calendar chip sends it to Visor or to a Google calendar the agent can add to, with its title, time, time zone, location and notes.
- Settings, Calendars lists every calendar from Visor, Home Assistant and Google with a Show switch, and where new events go. Hidden calendars stay out of Calendar, Needs you and reminders. A switch beside Home Assistant or Google turns the whole source off, calendars it adds later included, and keeps each calendar's own choice for when it's back on.
- Each event has a Remind me chip: None, At start, 5, 10, 15 or 30 minutes, 1 or 2 hours or 1 day before, or the default. Home Assistant events get one too, which Visor keeps. An event with its own reminder shows a bell and its lead on the calendar.

### GitHub lists

- All PRs combines your PRs and review requests without duplicate rows. Stacks start collapsed unless they hold the open PR or a part that needs attention.
- Review requests respect your approval, explicit re-requests, and dismissed required reviews rather than another reviewer's approval.
- Opening a PR in GitHub also refreshes its state in Visor.
- Your PRs and All PRs can show your 50 most recently updated merged or closed PRs, read from GitHub only when you choose that state. Default lists, tab counts and review requests remain open-only.
- Ready now means approved, passing checks and mergeable. Running checks or a missing approval count as Waiting.
- A conversation can hold several pull requests, across repositories, with checks for each. Its header shows no PR button until there's one, a link for one and a menu with each one's state for several. Checks on a PR outside the ticket come from GitHub alone, and the badge never shows a pass it doesn't have.
- A stack of PRs folds into one row with a timeline of its parts, top first.
- A pull request's Ask Visor opens a side chat about it, or the chat it already has. Its Files tab has Guided review, a side chat whose first answer walks through the riskiest spots, each linked to its line in the diff.
- A draft PR you can edit has Mark ready for review in its Draft menu. Merged PRs turn purple and say who merged them.
- Jira statuses and PRs share one set of stage colors, and compact Jira rows lead with a status-colored Jira icon, like PRs.
- Errors from GitHub say they came from GitHub, and Jira errors show one clean line instead of jira-cli's help page.

### Filters

- Filters take several choices. Menus stay open while you pick, with a check beside each choice, and the X clears them all. Pick Failed and Running, or two repositories, to see either.
- Sidebar filters keep statuses, sources and repositories in separate sections. Choices of one kind add up and different kinds narrow each other, so Working and Jira shows working Jira tickets. The filter icon shows how many are on.
- On GitHub, Your PRs and All PRs show open states beside Merged and Closed, such as Needs attention and Merged. Repository, label and workflow pickers take several too.
- Jira's board drops Only my issues; pick yourself among the people instead. Issue types, search statuses and the sidebar's statuses take several.
- A link to one filter reads as before, like `?show=ready`. A filter saved by an older version starts cleared.

### GitHub checks

- Conversation checks load large job logs instead of failing with a response error. When a log can't be read, Try again reads it again.
- In conversation and PR checks, each step shows only its own output, the step list is the one thing that scrolls, and logs with tens of thousands of lines stay quick. A log over 8 MB shows its end, with a note to open GitHub for the full log.
- Re-run a job, failed jobs, or the whole workflow from conversation and PR checks, with confirmation before using Actions minutes.
- Both checks views use the same Actions run link. Refresh log, Re-run, Actions run, and GitHub have distinct icons and keep the job title on its own row.
- External GitHub destinations use the GitHub brand icon while keeping their labels and external-link indicators.
- On a phone, checks open a full-height log, moving between jobs follows Back, and re-run options sit in the actions sheet.

### Code editor

Turn on Settings, Editor, Edit files in Visor to change files. With it off, the same editor stays read-only, with comments and message chips still available. Saving asks before overwriting changes made on disk.

#### Language tools

- TypeScript errors, suggestions with automatic imports, colored hover, signature help and highlights for other uses of a name.
- Definition, type, implementation and references through `gd`, `gy`, `gI` and `gr`, plus rename and code actions.
- File symbols through `gO` or `Space s s`; project symbols through `Space s S`.
- A filterable symbol panel on `Space c s` follows the cursor. Breadcrumbs show the current location above the code.
- Call hierarchy on `Space c h`. Grow or shrink selections with `Alt-o` and `Alt-i`, or `Ctrl-Space` and `Backspace`.
- Copilot suggestions show as ghost text, with Copilot's language server bundled in the app.
- Restart the language server with `Space c R`, toggle inlay hints with `Space u h`, and organize imports with `Space c o`.
- Rust, Python, Go, JSON, CSS and HTML support when their language servers are installed. Language server status in the palette explains what's missing.
- In projects with lint settings, `bun lint` findings join TypeScript errors in diagnostics, `]d`, `Space x x` and `gA`.

#### Editing and navigation

- Tabs per project, LazyVim's `Space b` tab keys, which-key, a floating command box, and cross-file jumps through `Ctrl-O` and `Ctrl-I`.
- Vim text objects such as `daq`, plus surround commands `ys`, `yss`, `ds`, `cs` and `S`. Tag changes such as `cst<div>` repeat with `.`.
- HTML and JSX tags close automatically and rename their partner. Brackets close automatically too.
- `gcc` and `gc` toggle comments; `Alt-j` and `Alt-k` move lines. Indents follow the file, four lines remain around the cursor, and yanks get a highlight.
- Bun formatting on save and `.editorconfig` support. Settings, Editor adds optional autosave, per-language indent, wrap and format-on-save settings, and custom Vim mappings such as `jk` to `<Esc>`.
- Folding through `za`, `zc`, `zo`, `zR`, `zM` and the gutter. Word wrap, relative line numbers, indent guides and multiple cursors with Vim off.
- The status line shows language, indentation, line endings, encoding and selection. Theme syntax colors and word suggestions also work without a language server.
- Save with Ctrl+S or `Space f s`. Use `:e`, `:wa`, `:qa` and `:wqa` to open, save and close files. Reopen closed tabs, browse recent files, use tab menus, or drag tabs to reorder them.
- Find, replace and go to line in a file look like the code finder, which grows to show more of the file and says when it's still searching. The `:` command box sits near the top.
- `:w path`, `:saveas path` and Save as create a new file. They never overwrite one, even with `:w! path`.
- `Space c u` or Undo on the status line reverses a rename or code action across every file it wrote.

#### Files, search and panes

- The file tree creates, renames, drags and trashes files, updating imports after moves. New folder and `A` create folders, including real empty folders.
- Folders in file trees, diffs and pull requests show a folder icon, open while expanded, and long names are cut in the middle with an ellipsis, keeping the extension.
- The file tree's toggle sits in the rail as Collapse files or Show files, like other views' sidebars, instead of under a Files heading.
- Select multiple rows with Shift, Command or Ctrl-click, or `v`, for dragging and Trash. Filter the tree with `/`.
- Undo follows a move, rename, new file or Linux trash. On macOS, restore trashed files from the system Trash instead.
- New and moved files appear in the tree immediately, even on busy machines. The tree also has Duplicate and Collapse all.
- Images display in Code; Markdown has a preview.
- A tab closes when its file is deleted, as soon as the folder's watcher hears about it, whether or not the file is showing.
- Search supports Match case, Whole word and paths such as `src/**, !*.test.ts`. Grep's `Space s r` opens project-wide replacement with previews, regex `$1` substitutions, per-match and per-file exclusions, and Undo.
- Files from 2 MB to 50 MB open read-only without syntax colors. Non-UTF-8 files display read-only with their encoding on the status line.
- Split Code with `:vs`, `:sp`, `Space |` or `Space -`. Move between panes with Ctrl-H/J/K/L or Ctrl-W commands; close one with `:q` or `Space w d`. Both panes share one document when showing the same file.
- `Space f t` or `Ctrl-/` shows the folder's terminal beside the file. `Space t r` and `Space t t` type commands for a test or its file; `Space r t` lists project scripts. References also use `Space r r`.

#### Review and agent comments

- Yanks and `gs` can wait as message chips. Comment on a line or a whole file, or use `:ask` to ask from the editor. Sent comments remain as cards; diff comments use the same controls.
- Agents can resolve comments with reasons, reply in their threads, or leave comments for you to reply to, resolve or dismiss.
- Explain this on `Space a e` and Fix this on `Space a f` send the selection or symbol to the conversation in that folder.
- Git gutter marks support `]h` and `[h`, old text on `Space g h p`, hunk revert on `Space g h r`, blame on `Space g B`, and file diff on `Space g D`. These actions also appear in the right-click menu.
- Disk changes appear with old lines above each change. Accept or reject individual changes or all changes, navigate with `]r` and `[r`, and use the `Space a` review keys. The bar names the conversation when exactly one is running in that folder.
- Compare handles disk changes that conflict with unsaved edits. Choose either side of each difference and finish with a merged, unsaved document. A deleted file stays open during review and can be restored.

### Speed

- Pages load about half the code they did: conversations, Markdown, setup and sign-in load only where they show, and the Projects page no longer waits for the editor.
- While an agent replies, only the new text of its reply is sent, and the sidebar and the conversation do a fraction of the work they did, and the Code view checks its folders without rereading every project on each request.
- A window left open across an update reloads itself once when it needs a part of the new build, instead of failing to open it.

### Vim and keys

- Vim keys turn off on mobile-sized screens without changing your saved desktop preference. Returning to a wider screen restores that preference.
- With Vim mode on, Space starts the leader on a focused button, link, tab or row. Enter still presses it.
- `Ctrl-H`, `Ctrl-J`, `Ctrl-K` and `Ctrl-L`, and `Ctrl-W` followed by a direction, move between panes across the app, not only in Code. Off macOS, `Ctrl-K` still opens Search code.
- `j` and `k` move through every row in a pane, like the sidebar's Needs you, Tickets and Assigned, crossing from one list to the next and stopping on section headings and Show more on the way. `}` and `{` jump to the next or previous section, and `gg` and `G` to the first and last row. A folded section is skipped apart from its heading.
- Every area of the screen is a pane you can reach with `Ctrl-H`, `Ctrl-J`, `Ctrl-K` and `Ctrl-L`, as Neovim's windows are: the rail, the sidebar's search row and lists, the top bar, a conversation's header, transcript, Todos, Agents and message box, the details panel while it's open, page headers, Jira and pull request asides, and the terminal. Moving goes to the nearest pane that way, level with where you are, and going back returns to the pane you left. Focus lands where it was in that pane.
- In a row of controls, like the top bar, the rail or a page's header, `h` and `l` move between them, `j` and `k` a row down or up, and `gg` and `G` to the ends. Enter presses one.
- Moving into the message box starts it in Vim's normal mode, so `i` types, and from normal mode `Ctrl-K` and the rest move on to other panes.
- From the message box's normal mode, `j` on the last line or `Ctrl-J` moves to its toolbar: attach, the model and thinking pickers, usage, the Vim badge, the mic and send. `h` and `l` move along it, Enter opens one, and `k` or Esc goes back to the text.
- `Ctrl-K` from a project chat's transcript reaches its header's Jira and pull request chips, instead of outlining the whole page and sticking there. The Usage and Settings headers are panes too.
- Option with punctuation, like `⌥[`, works for shortcuts on a Mac, and AltGr on Windows and Linux keyboards types its character instead of acting as Ctrl and Alt.
- Focus rings show only when you move with the keyboard or Vim. Clicking a field, or opening a picker with its search already focused, shows just the caret.
- Key names in Settings, which-key and the key guide use a monospace font, so keys line up.
- If saving Vim mode on or off fails, the switch goes back to what the server last saved.
- Space mappings work in the message box's visual mode, every leave-insert key from Settings works again, `.` in one Vim box no longer repeats what you typed in another, and Vim keeps its mode and undo across the Markdown preview.
- Vim navigation stays inside the focused pane while it scrolls.
- The message box and every Markdown box, like task descriptions and review comments, use the same Vim as the code editor, so they gain named registers, `/` search, `:` commands and macros, and your own Vim mappings work there too. Keys like `jj` to leave insert mode now need to be typed within 200 ms, as in the editor.

### One CLI, visor

- `cl` is now `visor`, the one CLI this repository builds, and keeps its config and history in `~/.config/visor/personal`. The team's own commands moved to a visor built outside this repository, which Visor runs through `VISOR_CLI_PATH`.
- Visor Team and Visor are one app, Visor. It shows what its bundled `visor` offers, which `visor capabilities` reports, instead of having editions: GitHub's Deploy tab appears beside a `visor` that deploys, and lists the apps and environments that `visor` names. Setup offers the bundled `visor` for your terminal. On Linux the package is `visor-desktop` for both.
- A visor of your own builds with `VISOR_CLI_ENTRY` and `VISOR_CLI_OUT` and runs through `VISOR_CLI_PATH`. `VISOR_CLI` and `VISOR_EDITION` are no longer read.
- `visor` decides how it manages each repository and tells Visor, so Settings, Repositories shows its choice, and Jira tickets start by default in the first repository a provider of its own claims ("Detect with visor"). `visor` manages a repository no provider claims with its generic one instead of refusing it.
- Link it with `bun run cli:install` and source `cli/visor/bin/visor-wrapper.sh`, in place of the old `cl` link and wrapper.
- Settings no longer asks which CLI reads usage, since there's only one.
- Agents still can't deploy through `visor`, or through one of your own that `VISOR_CLI_PATH` names, by its path or name, through a link to it, or run from its source with `bun`, `node` or `tsx`. A copy of it under another name isn't recognised.
- `visor` opens on Home, with a rail of sections beside it: what needs you from your PRs, reviews and Jira handoffs, the managed worktrees running with their ports, and how much of each AI provider's usage is left. `Ctrl-H`, `Ctrl-L` and `Tab` move between the rail and the pane, each section has a letter, and the leader keys work as before, now with `?` as well as `Space`. Once a section has the keys the rail shrinks to icons, on Home too, and shows its labels again while you choose a section. Only the part with the keys shows its selection in teal; the other keeps a quiet marker.
- A command that opens a view, like `visor usage`, shows just that view, without the rail.
- Worktrees › Dev containers starts a worktree, or a new one, in a dev container the way Visor does, then shows its services and ports, which Home lists too. A running container can restart or stop, and removing one asks first and keeps the worktree. Docker that isn't running, a repository without its own dev container config, a worktree that already ran on the host and a failed start each say what happened, a failure with the end of its output.
- In a terminal under 80 columns or 20 rows the rail turns into a menu.
- A one-line header replaces the big banner and the status bar: Visor's wordmark, with the branch, the worktree and the time across from it, above a faint line. The rail shows where you are. Each view has one line of keys, and faint lines separate the sections of Home, a PR and a ticket. Home keeps its spacing tight and lists more of what needs you in a tall terminal. A short splash of Sentinel plays on startup, as large as the terminal fits, and any key skips it. Panes that are loading show a small version of it.
- `visor` wears Visor's theme over your terminal's own background, falling back to One Dark, and changes with it as you switch back to the terminal. Tools, Theme picks a theme for the app and the CLI together. AI usage shows OpenAI's, Claude's and Copilot's marks with a Nerd Font 3.5.1 or later.
- AI usage is laid out like the app's Usage page: the window closest to its limit first, then each provider with its windows most used first, each a bar with its percent and reset time, and banked resets or an old reading noted below. Wide terminals show two providers side by side.

### Usage

- `visor usage` shows real percentages again. The built CLIs were compiled as if for server rendering, which dropped component state and effects, so every bar stayed at 0% and things like spinners, the status bar clock and Show more stopped working.
- Codex usage keeps updating without opening Codex. When the Codex CLI login is about to expire, or the usage API turns it away, the CLI refreshes it the way Codex does and saves the new tokens for Codex. A login that can't be refreshed asks you to sign in again.
- Claude Code usage keeps updating the same way when Claude Code keeps its login in `~/.claude/.credentials.json`, as on Linux. The new tokens go back into that file in Claude Code's own format. A login in the Mac Keychain is still only read.
- Usage shows one account per provider, under the provider's name, like Codex or Claude Code. Several Codex logins in `multi-auth.json` are no longer read: Codex usage comes from Visor's Codex sign-in, or the Codex CLI's when Visor has none. Readings saved by an older version are read again instead of shown.
- `visor --ai-usage-json` speaks [version 2](apps/cli/USAGE-PROTOCOL.md), which answers with one `account`, or `null`, in place of an `accounts` list and no longer takes an `accountId`.
- Limits in the status line that couldn't be refreshed show in a muted color instead of looking current.
- Usage no longer reads Cursor or OpenCode Go, and model pickers no longer offer OpenCode Go for its limits. GitHub Copilot usage comes from your `gh` login only.
- Copilot usage reads its organization and monthly credit allowance from `ai_usage.copilot_credits` in the CLI's config, like `{ "org": "…", "limit": 12000 }`. Add it to `~/.config/visor/personal/config.json`, or Copilot shows as not set up. The `COPILOT_AI_CREDITS_*` environment variables and the old variable that hid usage are no longer read; each provider's switch in the config hides it instead.

### Bot and crons

- A cron can continue today's chat, or its latest open chat until that's resolved, instead of starting a new chat every run. A scheduled run waits while the chat is still on the last run or waiting on you, and Run now waits behind it. Deleting today's chat, or changing the cron's project or sandbox, starts a new one.
- Settings, Workflow has Pause automatic runs and a Daily spend cap for automatic runs. While paused, or once today's cron and heartbeat chats reach the cap, scheduled crons and heartbeat checks are skipped and their history says why. Run now and Check now still run.
- Set a time limit for a cron's pre-run script in Tools or on the Crons page. A scheduled tick is skipped while the script's last run is still going; Run now starts its own.
- A cron or heartbeat cut off by a crash or `backend:stop` runs again when the backend starts.
- A running cron's row in the sidebar shows its working pet, like other chats.
- Crons keep their order across daylight saving changes, and Discord keeps reconnecting after its connection is cut.

### Settings and setup

- Settings uses the room on large screens, with page titles first, icons on its groups and resizable, collapsible sidebar controls.
- Settings is a page per section, grouped down the side as General, AI, Work, Connections, This Mac and Advanced. Each section has its own address, like `/settings/notifications`. Unsaved changes follow you from section to section, and leaving Settings asks first, as before.
- Search in Settings finds a setting by its name and lists matches by section. Picking one opens its page and puts you on that setting.
- On a phone, Settings is a list of sections with what's set where that's quick to show. A section opens with a way back, and the save bar stays at the bottom.
- The Skills and Agents directories moved from Advanced to Tools, skills and MCP. Google and Home Assistant stay on the Bot's Connectors page, and Settings links there.
- Settings, Sidebar arranges the rail: drag a feature, or focus it and press Alt+Up or Alt+Down, add and remove dividers, or go back to the default. Development and Chats always stay. Any other feature can be turned off, which takes it out of the rail, the command palette, the Mac app's Go menu and its shortcut, and Needs you; its pages say it's off, with a way to turn it back on. Calendar off also stops event reminders, and To-dos off stops to-do reminders. Bot off hides the bot's pages but its crons keep running.
- GitHub leaves the command palette and the Go menu too when `gh` isn't installed, as it already left the rail.
- Settings, Instructions edits your own `AGENTS.md` and `APPEND_SYSTEM.md`, which every conversation on the instance reads: `AGENTS.md` first in the prompt, `APPEND_SYSTEM.md` at the end, as the Pi coding agent does in the terminal. Either can link to `~/.pi/agent` so both share it.
- Settings, Tools, skills and MCP filters each list by text and by All, On or Off, plus On demand and Always on for tools, with counts.
- Settings' side list starts with Back to Visor and the collapse toggle in one row, below the Mac window buttons, and tooltips near the top open below their controls.
- Saving your name can't get stuck after a slow save.
- Restarting linked backends from Settings keeps checking on them while the window is hidden, so a restart started before you switch away still finishes.
- Vault and Home Assistant addresses, and the pages agents fetch, are refused when they have a user name or password in them, like `https://me:secret@example.com`.
- A daemon that can't start says why and exits with status 1, and a restart that can't replace itself exits instead of hanging.
- The Fork to Pi export answers 404 for a method it doesn't take, instead of 405, and 400 for a body that isn't JSON, instead of 409. Across the API, a request whose session can't be checked answers 401.
- `bun run backend:stop` stops the backend for good. It used to keep running in the background, still connected to Discord and Home Assistant.
- The backend's log has timestamps, rotates at 10 MB and takes its detail from `VISOR_LOG_LEVEL`. It never records tokens, request bodies or file contents.
- Linked instances and Home Assistant voice requests with a valid key now work through a plain reverse proxy that doesn't send an origin.
- The Code view checks a folder is still the same folder before trusting what it knew about it, a language server stops answering once its folder leaves the Code view, and slow uploads can't tie up the backend.
- Agents can no longer get past the rule against pushing the default branch, merging or deploying by writing the command in an unusual way, like `cat <(git push origin main)`, brace expansion or a git alias. Commands are read with a real bash parser, and anything it can't fully follow is refused in the stages that limit commands.
- Visor checks the voice model it downloads against its published checksum and throws away anything that doesn't match. Agents reading a web page get its links, tables and code instead of flattened text.
- Commands the backend runs, like `gh` and `git`, always see your login shell's PATH and settings, even when the backend started from launchd or systemd before they loaded.
- A checkout runs on your own Bun canary (`bun upgrade --canary`) instead of a copy it installed, until Bun 1.4.4 ships and Visor moves back to stable. If you set up the background service, run `bun run setup --service` again with your `--hostname` after updating, so systemd or the LaunchAgent runs that Bun, like `~/.bun/bin/bun`. The next `bun install` removes the old copy from `node_modules`.
- The desktop app ships the Bun that built it and checks each time it starts that the binary still matches the one recorded at build time.

## 0.2.0

### Navigation

- Move around with an icon rail beside a collapsible work list you can resize. The rail stays put on Code and in expanded diffs, pull requests, terminals and artifacts, and leaves room for the Mac window buttons.
- Needs you and Working combine chats and tickets from every linked instance, labeled by device, above Pinned, each view's own list and Snoozed. Nothing is listed twice, and the top bar counts the same items.
- Settings, Appearance sets every sidebar row to Comfortable or Compact, shared across linked instances.
- The command palette has a new look, with search across chats, tickets, projects and actions, and category filters.
- Search tickets and chats by title, key, project or branch from the sidebar. Bot, Jira and GitHub get their own search and filters, and a filter that wouldn't change the list stays out of the menu.
- Model rows fit on one line, with the provider's icon, a fixed column for context size and room for the hover.
- Model pickers filter by provider with a row of chips, each with the provider's mark in its own color. The same mark shows on the model button and on every chat and ticket in the sidebar, so you can see what each one runs on.
- The Usage page leads with the limit closest to running out, then lists every provider's limits as rows, most used first. OpenAI accounts also show banked resets and when the next one expires.
- Start a chat linked to a Jira ticket in any project, not only a plain chat.
- Copy a ticket's key or Jira link from its Jira page, its details panel or its right-click menu.
- The details panel's Session section shows cost, cache hits and misses, context and each model's share. Environment only speaks up when worktrees or the browser aren't set up.
- The home page and the need you and active runs badges cover every linked instance, and the badges open a list to jump to.
- Refresh Usage from its page, and switch projects from a project's top bar. Agents show their provider's icon.
- Focus rings look the same everywhere and stay inside their element, and search fields ring as a whole, not just the text inside.
- Code no longer shows Needs you above the files.
- macOS permissions, in onboarding and Settings, show a check only when Pi can confirm access, and say how to turn on anything else, since macOS doesn't let apps read those switches.
- Opening a finished chat from a linked instance clears it from Needs you without having to click inside it first.
- Focus view has no sidebars until you ask for them with their icons, and closes them again each time you enter it.
- Menus and filters share one design: label first, then any count and a check on the right. Choosing the current filter again clears it.
- On phones, filters, menus and pickers open as bottom sheets, the sidebar is one scrolling drawer, the command palette drops its keyboard hints, and the menu button is a plain icon. Page headers take far less room, so lists start near the top.

### Conversations

- Tool calls fold into one line per run, with colored icons for each kind of work and any failures counted in red. The run Pi is working in stays open with its latest calls, and anything you open stays open.
- Opening a call shows its full command, or labelled fields, instead of raw arguments. Edits show the file's real line numbers and changed lines, and reads and writes are numbered too.
- Open a project file from its tool call in your editor, in the desktop app.
- Agents can make images with your ChatGPT subscription when you ask, like a mockup, once you sign in under Settings, Image generation. The image shows in the chat, and the original is saved for the agent to copy into a project.
- Pi's voice is off until you turn it on, for one conversation with `/voice` or for all of them under Bot, Voice.
- Finished answers stay in Needs you until you've seen them. New answers show again; approvals and blockers still need action.
- Snooze a chat or ticket for an hour, four hours, the next workday, next week or a chosen time, without pausing its work. New attention brings it back early.
- Include project files in a message with `@`, including in a new project's first message, up to ten files and 64 KB.
- Conversation controls adapt to the conversation's width, with anything that no longer fits under More. On phones that leaves just details and More, so the title gets the room.
- The details panel has a new design, opening on the item, its links and every stage. Focus mode on desktop docks it beside the conversation instead of sliding it over, and phones keep links and stages there.
- Thinking and model-waiting text has a subtle moving highlight. Reduce Motion turns it off.
- Subagent rows and headers use the same icon and color, readable model names and thinking levels.

### Projects, code and GitHub

- The terminal follows your theme with its own colors, and closes when its shell exits.
- Choose a local editor in the desktop app and open projects, files and lines from conversations, code and diffs, locally or over SSH. Remote files are never downloaded. Editor controls only appear in the desktop app.
- Edit a project's display name, color and icon. Favicons are found automatically, including in monorepos.
- Open an assigned ticket's Jira page by clicking its key or title; the play button starts work.
- Pull request descriptions and comments show GitHub image attachments, without sending credentials to image hosts.
- GitHub repository filtering has its own settings section and stays local to each instance.

### Linked instances

- Link your instances under Settings, Instances. They share your name, photo, password, keys, Vim mode, theme, Mac window look and instance list, and each keeps working while the leader is away. Notifications go to the leader, so the separate pairing under Notifications is gone.
- Switching to a linked instance opens it signed in, and opening a linked row lands on that conversation.
- Restart one linked backend or the whole group from Settings, Instances, one at a time with the current instance last.
- The instance menu shows online, offline and checking dots and checks again before switching. An offline instance stays listed, and the installed web app offers retry and a way back instead of a blank page.

### Vim and keys

- Vim mode follows you to every device. Its modes read as LazyVim's do: normal is blue, insert takes the accent.
- `i` outside a text box focuses the message box. In the composer's normal mode Space is the leader, and Escape moves to the conversation, where Vim's motions scroll it.
- which-key shows what can come next after a leader key, and Space ? opens a guide to every key.

### Settings and setup

- Settings reads shorter. Change an instance's password in Settings, Account, or reset a forgotten one from a terminal on that machine.
- Onboarding and desktop Settings share a guided macOS permissions section. Nothing opens by itself, and permissions macOS can't verify say so.
- A dropped connection no longer pushes the page around: short drops say nothing, and a longer one shows in the top bar or as a small pill on a phone.
- Password fields can show what you've typed, and focus rings match the composer's normal mode.
- The Mac app installs to and opens from `/Applications/Pi.app`. Keep one installed copy so permission restarts don't reopen an older one.
- The personal edition always reads usage with `cl`.

## 0.1.0

The first release of Pi Desktop, or Pi, for macOS and Linux. First launch guides you through setup. Pi Team also includes the team's own CLI and skills; Pi is the personal edition. Install one because both editions use the same app.

### Installing

- **macOS (Apple silicon).** Open the DMG and drag Pi to Applications. This build isn't notarized, so the first launch is blocked: open System Settings, Privacy & Security, and choose **Open Anyway** beside the message about Pi. If macOS says Pi is damaged instead, run `xattr -dr com.apple.quarantine /Applications/Pi.app` once.
- Linux packages support x86-64 on Ubuntu 24.04+, Fedora 42+ and Arch-based systems. Personal-edition packages use the name `pi-desktop`.

  | System | Team-edition install command                                |
  | ------ | ----------------------------------------------------------- |
  | Ubuntu | `sudo apt install ./pi-team-desktop_0.1.0_amd64.deb`        |
  | Fedora | `sudo dnf install ./pi-team-desktop-0.1.0-1.x86_64.rpm`     |
  | Arch   | `sudo pacman -U pi-team-desktop-0.1.0-1-x86_64.pkg.tar.zst` |

  The package manager installs WebKitGTK, GTK, AppIndicator and git. Apt and dnf also install the recommended bubblewrap for sandboxed crons. On Arch, run `sudo pacman -S bubblewrap`.

  On SteamOS or another read-only system, install the Arch package in an Arch distrobox and add it to the app menu with `distrobox-export --app pi-desktop`.

- Each download has a `.sha256` beside it, to check with `shasum -a 256 -c` or `sha256sum -c`.

### Getting started

- First-run setup covers your profile, model sign-in, theme, tool checks, skills, and projects/worktree folders. macOS also gets window appearance and Homebrew commands for missing tools. Run setup again from Settings, Account.
- macOS setup explains App Management for updating other apps, and Full Disk Access for Desktop, Documents, Downloads and iCloud Drive.
- **Only what you need.** `gh` and `jira` are optional: without `gh` the GitHub page stays out of the way, and without Jira only Jira tickets are missing. Chats, projects and local tasks work either way. The Jira page also needs `JIRA_API_TOKEN` set in your shell profile.
- **Your profile.** Settings, Account changes your name and photo; messages show them instead of a built-in owner.
- **Sign in with Claude, ChatGPT or GitHub Copilot, or add an API key.** Setup explains the Claude Code subscription route through `pi-claude-code`.
- **`cl` included.** Pi carries its CLI, so nothing else needs installing. Pi Team also carries the team's own CLI, which setup can link into your terminal.
- **Skills to install.** Setup offers the skills Pi's stages follow (`pr-description`, `pr-babysit`, `merge-conflict`, `gh-stack`, and the team's own in Pi Team) and copies them into your `~/.agents/skills`, leaving any you already have alone.
- **Runs in the background.** Closing the window leaves Pi's backend running for crons, Discord and your other devices. Settings, Background starts it at login (a LaunchAgent on macOS, a systemd user service on Linux, through the box when Pi runs in a distrobox) and restarts or stops it.

### Working on tickets

- A Jira ticket or local task moves through research, branch, reproduce, implement, validate, review, publish and babysit in one conversation, pausing after each stage in Manual or continuing in Auto.
- The agent never merges a pull request, pushes the default branch or deploys, and only moves a Jira ticket at Publish and Babysit. You can merge and deploy from the app yourself.
- Background subagents, going back to an earlier stage (even after a ticket completes, for its next stacked part) and splitting work into a new chat.
- `/compact` to shrink a long conversation, and `tidy_up` for agents to clear finished todos and subagents.
- Replies that stall for three minutes retry, and a working row shows while the model thinks.
- An hour-long prompt cache by default, with five minutes in Settings, Models.

### Reviewing and shipping

- Diffs against the working tree, main or the base branch, matching what the pull request shows after a rebase. Project chats show the diff of the worktree made for their linked ticket.
- Pull request pages with reviews, comments with avatars, quote replies, labels, reviewers to request or remove, checks with smooth long logs, re-running a job, and merging.
- Pull requests filter by label across every repository.
- **Deploy** (Pi Team): pick environments, tags and apps, read the plan the team's CLI makes, confirm, and follow each workflow's run with its jobs, steps and logs.
- A read-only code view with a fast finder (⌘O files, ⌘K grep; Ctrl on Linux).

### Chats and projects

- Plain chats, chats inside a project's folder or worktree, crons, pins and a remembered layout: the sidebar, run details and each section and project fold the way you left them.
- Chats are plain Pi. A cron that reads email, the web or other people's words can run in a sandbox that hides Pi's own secrets.
- Every shortcut can be remapped in Settings, Keyboard, with Vim keys throughout. With Vim mode on, LazyVim's keys work too: Space as a leader (Space Space or `f f` to find files, Space / to search code, Space e for the sidebar and more), Shift+H and Shift+L for back and forward, and `jj` or `hh` to leave insert mode in the composer.
- Themes for the whole app and its code.
