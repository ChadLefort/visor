---
title: Conversations
description: Write messages, run shell commands, mention models and instances, and use shortcuts and the terminal.
---

![A ticket's conversation waiting at the Publish stage, with its stage and links under the title, the agent's work, a Start Publish button and the details panel](../../../../assets/screenshots/conversation.webp)

## App shortcuts

Off macOS, use Ctrl instead of ⌘. Customize or disable shortcuts in **Settings, Keyboard**. The Mac app also lists them under **View, Show All Keys**.

| Key   | Action                                                                                                                                                                       |
| ----- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| ⌘P    | Open the [command palette](#command-palette)                                                                                                                                 |
| ⌥⌘N   | Start a new chat in the Mac app                                                                                                                                              |
| ⌘,    | Open Settings in the Mac app                                                                                                                                                 |
| ⇧⌘C   | Show or hide a conversation's checklist in the Mac app                                                                                                                       |
| ⌘E    | Toggle sidebar                                                                                                                                                               |
| ⌘D    | Toggle run details. In the Mac app that's ⇧⌘D, and ⌘D closes a pane                                                                                                          |
| ⌘F    | Focus conversation, which a page without one leaves, or the page filter on GitHub, Jira, and Crons. In the Mac app, a page without a conversation opens the sidebar's search |
| ⌘B    | Toggle the desktop browser                                                                                                                                                   |
| ⌘L    | Go to the browser's address field                                                                                                                                            |
| ⌘G    | Toggle the Git panel                                                                                                                                                         |
| ⌘T    | Toggle terminal in the Linux and Windows apps, or Ctrl+` in browsers. In the Mac app, open a new tab, and Ctrl+` opens a terminal                                            |
| ⌃⌥⇧⌘D | Dictate into the message box; press again to finish, Esc to cancel. Mutes voice mode                                                                                         |

Panes and tabs have [their own shortcuts](/docs/using/panes/#shortcuts).

### Command palette

⌘P searches chats, tickets, projects, Jira and GitHub, and runs actions such as opening a page. In the Mac app's menus it's called **Command Menu**. Narrow it with **All**, **Chats**, **Tickets**, **Projects**, **Jira**, **GitHub** or **Actions** under the search field. In the Mac app, Tab and Shift+Tab switch between them.

### Vim navigation

With Vim mode on, Space is the leader outside text boxes and in normal mode in the composer and single-line fields. Code view has its [own leader keys](/docs/using/code-editing/).

| Sequence                                     | Action                                                                         |
| -------------------------------------------- | ------------------------------------------------------------------------------ |
| Space Space or `f f`                         | Find files                                                                     |
| Space `/`                                    | Search code                                                                    |
| Space `:` or Space `o`                       | Open palette                                                                   |
| Space `e`                                    | Toggle sidebar                                                                 |
| Space `w` `n`, `s` or `t`                    | Go to the rail, sidebar, or top bar                                            |
| Space `w` `l`, `a`, `c`, `i` or `d` on a run | Go to the run header, conversation toolbar, conversation, composer, or details |
| Space `t`                                    | Toggle terminal. In the Mac app, open one                                      |
| Space `g g` on a run                         | Toggle Git                                                                     |
| Space `d`, `b`, `z` on a run                 | Details, browser, focus                                                        |
| Space `a` on a run                           | Archive or unarchive it                                                        |
| Space `f`                                    | Filter a list                                                                  |
| Space `?`                                    | Show all keys                                                                  |
| Shift+H / Shift+L                            | Previous / next tab, or back / forward without tabs                            |
| Ctrl+O / Ctrl+I                              | Back / forward                                                                 |
| `i`                                          | Focus the composer in insert mode                                              |

In the Mac app, finding files and searching code work only while Code is open. Space `t` opens a terminal below, or goes to the one that's already open.

On a long page in the Mac app, like a ticket, a pull request, Servers or Usage, the arrow keys, Page Up, Page Down, Home and End scroll with Vim on or off. You don't have to click the page first.

Which-key pops up after a short pause on a leader sequence until you press the next key, Escape, or click. Ctrl+H/J/K/L move between adjacent panes, while Space `w` jumps straight to a region and restores its last focus, dimming other areas while you navigate.

In the Mac app's browser, Ctrl+H goes to the tab list, Ctrl+K from the page to the controls above it, and Ctrl+J back to the page. On the controls, `h` and `l` step, Enter or Space presses, `i` or Enter edits the address, and Esc returns to the page. On the page, `j`, `k`, `gg`, `G`, Ctrl+D/U/F/B and Ctrl+E/Y scroll, with counts, and Shift+H/L switch tabs. Text fields get every key you type. `i` hands the page all plain keys until Esc.

In pickers like the palette, finder, and Jira boards, Esc enters normal mode. From there, `j`, `k`, `gg`, and `G` move through results, `w`, `b`, `e`, `x`, `dw`, `ciw`, `cc`, and `u` edit the query, and `q` or Esc closes the picker.

## Write a message

![A new chat in a project in the web app, with the menu open that chooses between In the directory, New worktree and existing worktrees](../../../../assets/screenshots/new-chat.webp)

The composer formats Markdown live, including bold, italics, strikethrough, inline code, fenced blocks highlighted in your theme's colors, quotes, lists, and links, and sends plain Markdown. Selecting text and typing a backtick wraps it in inline code.

On desktop, Enter sends and Shift+Enter inserts a newline, continuing lists and quotes until an empty item. On phones and iPads, Return inserts a newline; use the send button or ⌘Return on an iPad keyboard. Conversation links open in a new tab, and external links open in your default browser from the desktop app.

In the iPhone app, tap an attached photo to mark it up full screen before sending. Draw arrows, boxes, circles, freehand lines and text labels in red, undo the last mark, and tap **Done** to replace the attachment with the marked-up copy, or **Cancel** to keep the original.

### Slash commands

Type `/` in the message box to list the commands that apply to the chat. Keep typing to narrow the list, and press Enter to pick one.

| Command                          | What it does                                                                                      |
| -------------------------------- | ------------------------------------------------------------------------------------------------- |
| `/new`                           | Start a new chat                                                                                  |
| `/resume`                        | Find another conversation                                                                         |
| `/btw <question>`                | [Ask on the side](#ask-on-the-side)                                                               |
| `/todo <text>`                   | Add an item to the chat's checklist                                                               |
| `/stop`                          | Stop the current response                                                                         |
| `/copy`                          | Copy Visor's last reply                                                                           |
| `/model <model>`                 | Switch the model                                                                                  |
| `/fast`                          | Turn fast mode on or off, on models that have it                                                  |
| `/thinking [on, off or a level]` | [Show or hide thinking](#manage-context-and-panels), or set its level                             |
| `/context`                       | Show what's in the context window                                                                 |
| `/compact [focus]`               | [Summarize the chat](#manage-context-and-panels) to free up context                               |
| `/auto`, `/manual`               | Continue through a ticket's stages, or pause after each one                                       |
| `/approve`                       | Approve the stage that's waiting                                                                  |
| `/worktree <branch>`             | Move a project chat into its own worktree                                                         |
| `/worktree`, `/folder`           | In a new project chat, pick a new worktree or the project directory                               |
| `/code`, `/diff`                 | Open the chat's directory in Code, or its diff. Not on the iPhone                                 |
| `/pr`, `/jira`                   | Open the linked pull request or Jira ticket                                                       |
| `/fork`                          | [Fork the chat to Pi](#fork-a-chat-to-pi). Not on the iPhone                                      |
| `/voice`                         | Turn on [voice mode](/docs/using/voice/#voice-mode), or spoken replies in the Mac and iPhone apps |
| `/progress`                      | Show or hide the todos, agents and review sections. Not on the iPhone                             |
| `/keys`, `/vim`                  | Show all shortcuts, or turn Vim keys on or off. Not on the iPhone                                 |
| `/skill:<name>`                  | Run a skill                                                                                       |

The terminal chat has [its own list](/docs/settings/cli/), and an agent CLI's [chat view](#chat-view-for-agent-clis) lists that agent's commands.

### Quote part of a reply

Select text in a message, right-click it and choose **Comment** to quote it in the message box. On a phone, a **Comment** button shows when you select text. In the Mac app, right-click a message for **Quote in reply**, which quotes all of it.

### Attach a screenshot

In the Mac app, press ⇧⌘S and drag over part of the screen. The picture is attached to your message. Visor needs [Screen Recording](/docs/settings/desktop/#screen-recording) for this. **Screenshot** is also under **+** in the message box, with **Photo**, **File**, **Link** and **Shell mode**.

### Start a chat where it works

A chip by a new chat's message box shows where it works, such as **In the directory** or **No directory**. Click it to change that:

- **In a project.** Pick **In the directory** for your checkout, **New worktree** branched from the repository's default branch on first edit, or an existing worktree showing branch, last activity, and linked Jira ticket. The web app shows its open PR too. Chats in existing worktrees stay in the project's section in [Work](/docs/using/sidebar-and-needs-you/#chats-and-work).
- **Outside projects.** Pick **No directory**, a recent directory, or **Choose directory…**, which opens a directory dialog in the Linux app or path autocomplete in a browser. The chat works there without adding it as a project, and non-Git directories edit directly without worktree options. A chat with **No directory** lists under Chats, and one in a chosen directory under Work. The Mac and iPhone apps offer only **No directory** and your projects, so [add the directory as a project](/docs/using/projects-and-worktrees/#add-a-project) first.

In a project, if you've [set up VMs](/docs/using/vms/#set-up-devvm), a second chip picks **This computer** or a VM.

In the Mac app, a new chat opens on a page of its own. A project's **+** opens it in that project, and the menu at the top switches to another project. The page keeps the message you started, one for each project and one for chats outside a project, until you send it, even after you quit Visor.

On the iPhone, a new chat in a project shows the same chip beside the project's. Tap it to pick **In the directory** for your checkout, **New worktree** branched from the repository's default branch on first edit, or one of the project's existing worktrees. Each worktree shows its branch, when it was last used and its Jira ticket. Picking an existing worktree links its ticket.

Visor validates chosen directories before starting. The directory must exist and be readable. It can't be your home directory, a parent of home or Visor data, or `~/Library`. System directories like `/usr`, `/etc` and `/System` are out too, and so are hidden home directories like `~/.ssh` and `~/.config`. Symlinks are resolved before checking. Only you can pick a chat's directory; remote instances can only clone into the [clone directory](/docs/using/orchestration/#the-clone-directory) you configured.

### Link a chat to tickets, pull requests, todos and events

A new chat's links appear as chips above the composer. Picking an existing worktree automatically links its branch's Jira ticket. The web app links its open pull request too, showing **finding PR…** while GitHub responds without blocking send.

Use **+ Link** to search open todos, Visor events from one month back to three months ahead, Jira tickets, and pull requests. Entering a Jira key like `PROJ-5011` also lists every PR whose title or branch matches it, and full ticket keys or PR URLs link directly.

A chat can link multiple tickets and pull requests. The first ticket is primary and names its branch and worktree, and the first PR is its active PR. A new chat starts from at most one todo or event via radio selection. Starting a chat from a ticket, PR, todo, or event pre-fills its chip. Remove chips with ×, Backspace, or Delete.

The same **+ Link** picker works across Visor, using radio selection where only one link of a type is allowed and locking inherited links like a todo linked through its event.

### Link a running chat

Once started, a chat's links show in one button under its title. It has the ticket's and the pull request's icons in the color of their status, the pull request's checks, and how many links there are. Click an icon to open that ticket or pull request, or the checks to read them. Click the number for the whole list, with todos, events, pages, the VM and **Link something…**. The details panel has the same list under **Linked**, where **+** adds a link. Until a chat has a link, use that **+**, or **+** in the composer, then **Link**. Adding or removing links updates immediately, and removing the primary ticket promotes the next ticket.

In the web app, right-click an icon or row to open it locally, open it in Jira or GitHub, or remove the link. In the Mac app, right-click a ticket or pull request's icon or row to open it or copy its link. To remove a link there, open **Link something…** and click the checked row.

Visor notifies the agent about ticket or PR link changes on its next turn in a hidden note; todos and events arrive via linked planning context.

### Stash a draft

Press Option+S, or Alt+S off macOS, to park your current text, mentions, and attachments while you send another message. The web app's command palette has the same as **Stash the draft** and **Bring back the stashed draft**. The stashed draft restores automatically after that message sends, or press the shortcut again to restore or swap drafts immediately. Each conversation stores one local stash across reloads. Customize the shortcut in **Settings, Keyboard**.

### Run a shell command

Type `!` in an empty composer, or use **+** on a phone, to enter shell mode with monospace bash highlighting. Press Enter to run, Shift+Enter for newlines, and Backspace when empty, Escape, or **Exit shell mode** to leave.

Commands run on the owning instance in the conversation's worktree or directory, inside the VM if it runs in one. The conversation's sandbox still applies, but the agent's stage and workflow guard do not restrict your commands. You must be signed in as the owner to run or stop commands.

Output streams live, under **Output** in the web app, keeping the last 2000 lines or 50 KB, with exit code and duration. The Mac and iPhone apps show only its first 12 lines. Stop a command from its entry, the stop button, or Ctrl+C. Commands run independently of active agent responses and do not interrupt them.

Finished output enters Visor's context for the next turn by default. Type `!` again or toggle the badge to **bash, not shared** to exclude it from context while still saving it in the transcript. Interrupted commands stay stopped after a restart.

### Interrupt a response

Messages sent while Visor is working wait to steer it after the current step. Unread queued messages offer **Send now** and **Cancel**, which is **Withdraw** in the Mac and iPhone apps:

- **Send now** interrupts the active turn and sends the message immediately with its images. Foreground subagents stop with the turn; background subagents keep running. Already-completed side effects are not undone.
- **Send all now** interrupts once and combines multiple pending messages in order. The Mac and iPhone apps don't have it.
- **Cancel** or **Withdraw** pulls an unread message back into the composer, appending below any existing draft. It fails if Visor has already read the message.

### Ask on the side

Run `/btw <question>` to open a side chat in a right-hand drawer without interrupting or adding messages to the current conversation. It starts in the same project and quietly receives the parent conversation's title, directory, and recent messages as hidden background.

Use **Open as a conversation** to view it full-screen, or close the drawer and find it later in the sidebar. Code view and PR diffs also open side chats via [Send now](/docs/using/code-review/#comment-on-code), Ask Visor, or [Guided review](/docs/using/code-review/#chat-about-a-pr), and Code view's **Side chats** button reopens closed ones.

### Pick a suggested reply

When Visor ends a turn with a decision, it can show 1 to 4 reply buttons above the composer under the question, or "Suggested replies" when no question is set. Clicking a button sends it as your message. Buttons hide while you type in the composer and disappear once anyone sends a message.

In the web app, reach them with Shift+Tab and arrow keys, or in Vim normal mode with Ctrl+J from the conversation or Ctrl+K from the composer, then `h`, `l`, and Enter. Blocking questions replace the composer instead. Suggested replies appear in the app only, not on Discord or in voice replies.

If a turn ends or stops without written text, Visor shows "The model ended without writing a reply" under your message. Thinking and suggested replies do not count as a reply.

### Vim in text boxes

Turn on **Vim mode** in Settings, Keyboard. While it's on, the composer shows the current mode, and clicking it turns Vim off. With Vim mode on, Markdown boxes for the composer, tasks, crons, descriptions, comments, and reviews start in insert mode using the editor's Vim mappings and text objects like `daq`. Exit insert mode with Esc, `jj`, or `hh`. In the composer, a second Esc moves focus to the conversation for scrolling with Ctrl+D, Ctrl+U, Ctrl+F, and Ctrl+B, and Enter in normal mode sends.

Single-line fields such as **What needs doing?**, filters, search and Settings use picker Vim. The keys are `w`, `b`, `e`, `x`, `dw`, `ciw`, `cc` and `u`, with `i`/`a`/`I`/`A` to type. Ctrl+H/J/K/L switches panes, Enter submits, and a second Esc clears search. Fields inside dialogs and popovers keep Esc to close.

### Mention instances, models, subagents and files

Type `@` in the composer, including a chat's first message, to insert chips for linked instances, models, subagents, workflows, councils, or files. Use arrows to browse, Enter or Tab to pick, Shift+Enter for newlines, and Esc to dismiss. Moving the caret onto a chip reveals its raw syntax for editing.

In the web and Mac apps, sent messages show the same chips. Their text stays the raw syntax, such as `@studio` for an instance, `@studio:2` for a remote chat, `@anthropic/claude-opus-5-6:high` for a model and thinking level, `@agent:7` for an existing subagent, `@workflow:research-only`, `@council:co-review`, and `@src/app.ts`. Visor appends an internal note describing what each mention triggered. Plain-text requests also work via [`hand_off`](/docs/using/agent-tools/#chats-on-other-instances).

On the iPhone, `@` in a conversation's composer or a new chat's first message offers linked instances and their chats, models, subagents, workflows, councils, conversations and files. The phone inserts the raw syntax, and it takes effect the same way. A leading model switches the conversation's model, instance and remote chat mentions hand off, and a leading `@agent:7` steers that subagent, quote included. A steer takes text alone, so one with images attached is refused. Text you didn't type in the composer, like Siri requests and notification replies, never switches the model, hands off or steers a subagent.

#### Models

Selecting a model prompts for its thinking level next. The first choice keeps the current level, and typing `@opus:hi` jumps straight to the level.

A leading model mention switches the conversation's model before Visor reads the message, unless immediately followed by a new subagent and its task. See [subagents](#subagents). Invalid models block sending with an error. A model mentioned elsewhere tells the agent which model to use for a subagent or remote chat without switching the current conversation.

#### Instances

Mentioning an instance in your [linked group](/docs/settings/instances/#link-instances) starts a chat there on send, using the mentioned model or that instance's default, matched to its project by origin remote. Leading instance mentions are stripped from the prompt, and other mentions pass as plain text so the remote chat does not re-trigger them. Messages with only leading instance mentions are not sent.

Your [VMs](/docs/using/vms/#start-a-chat-in-a-vm-from-another-chat) are in the same list, linked or not, and so are those of linked instances. A chat in a VM works on that VM's project, with any of your models except Antigravity's. In a VM's own chat, `@` lists no instances or VMs.

In the web app and the terminal chat, a card under your message opens the remote chat. Answers and wait states report back under the instance badge. Once all remote chats from the message report back, the local agent speaks only if it has something to add. If an instance is unreachable or rejects the model, the card offers **Try again**, plus a default-model retry if the model failed. The Mac and iPhone apps show the card only when the remote chat couldn't start.

Example:

```text
@studio use @anthropic/claude-opus-5-6:high to run the migration audit.
```

#### Carry on a chat on another instance

Every `@studio` starts a new chat. To continue an existing chat this conversation started on that instance, select it under the instance in the `@` menu or type `@studio:` for mentions like `@studio:2`.

The message appends to that remote chat with its full context, unarchiving it if archived, and any model mention switches that chat's model. The remote chat links back to the parent conversation, and the local agent can also follow up using [`hand_off`'s `chat`](/docs/using/agent-tools/#chats-on-other-instances) parameter.

#### Subagents

The `@` menu lists **New subagent**, named definitions from global directories and project `.visor/agents` or `.pi/agents`, with project overriding global, and existing subagents. Projectless chats see global definitions only. See [subagents](/docs/using/subagents/#where-definitions-come-from).

- **Starting a new subagent.** Start a message with `@Reviewer <task>` or `@subagent <task>` to instruct the agent to call `hand_off` with `action: subagent` (background by default). In the web app and the terminal chat, selecting a subagent in the `@` menu offers an optional model override right after it.
- **Pairing with a model.** A model mention placed directly before or after a subagent with only spaces between overrides the definition's model for that subagent without changing the conversation's model. Words between them break the pairing, except a leading subagent with one model elsewhere in the message like `@Reviewer use @anthropic/claude-opus-5-6:high to review`.
- **Messaging an existing subagent.** Starting a message with `@agent:7` steers that subagent if it's running, or resumes it in the background if it finished or stopped. It reports back to the conversation when done. Council members can't be resumed. Mentioning an existing subagent elsewhere references it and passes its id for `hand_off`'s `resume`.

#### Workflows

Type `@workflow:` or pick under **Workflows** in the `@` menu to apply one of your [workflows](/docs/settings/settings/#workflows) on send. If multiple workflows are named, the first counts:

- Staged work before its first stage reports switches to the new workflow and restarts at stage one.
- Staged work past its first stage ignores the switch.
- A project chat adopts the workflow's stages from stage one, including on its first message.
- A projectless chat adopts all-read-only workflows like Research only and ignores workflows that edit files.

Plain-text requests use [`choose_workflow`](/docs/using/agent-tools/#workflows-and-splits) on staged work before the first stage reports.

#### Councils

Type `@council:` or pick under **Councils** in the `@` menu to stage one of your [councils](/docs/using/councils/) in a card above the composer using the rest of the message as the request. Invalid council files appear disabled with their error. Nothing runs until you press Start, unless you ask the agent in words to run it. See [start a council](/docs/using/councils/#start-a-council).

#### Files

In project conversations, `@` matches files from the instance's FFF index, excluding Git-ignored files. You can attach up to 10 files and up to 64 KB of total text per message; binary or unreadable files are rejected on send, and switching projects clears picked files. Sent file chips open in Code.

### Read back through a long conversation

Long conversations load the latest messages first and fetch older pages as you scroll up or jump via the outline's first mark. On phones, the title bar hides while scrolling down and reappears on scroll up, showing a count of other chats with unread completions.

In the Mac app, click a picture to open it larger. The left and right arrow keys step through several, ⌘0 fits a zoomed picture to the window, and **Open in Preview** opens it there.

### Manage context and panels

The ring by the message box shows how full the model's context is. Click it to see what takes up the space. In the Mac and iPhone apps you can also press **Compact now** there, and say **What to keep in mind** in the summary.

Run `/thinking` to show or hide the model's thinking in every chat, the same switch as [Show thinking](/docs/settings/settings/#appearance), and `/thinking on` or `/thinking off` to set it. `/thinking high`, or any level the chat's model offers, sets this chat's thinking level for the next request; a level it doesn't offer lists the ones it does. Pick **off** from the **Thinking level** chip, since `/thinking off` hides thinking.

Run `/compact`, with an optional focus like `/compact the open review threads`, to summarize history and free context once the conversation is idle. If the chat is still too short to summarize, Visor says there's nothing to compact yet. Visor also summarizes long chats by itself, and [Summarize long chats early](/docs/connect/models/#choose-a-default-model) sets whether it does so early to lower cost. Agents can load `tidy_up` via `tool_search` to clear completed checklist items and finished subagents while keeping open items and active subagents.

### Fork a chat to Pi

To carry on in the Pi CLI, choose **Fork to Pi** in the **More** menu of a project's chat. Visor copies the conversation into a Pi session and gives you the command that resumes it, which you run on the computer that hosts Visor. You can also download the session. Changes don't sync back. The iPhone app doesn't have it.

## Use the terminal

The built-in terminal runs Ghostty's emulator with your login shell, including your zsh profile, in the conversation's worktree, project directory, or home directory. In the web app, hiding the panel keeps the shell alive until the backend stops. A terminal can also have its own pane. Press ⌘\ in the web app (Ctrl+\ off a Mac) or ⌘N in the Mac app, then pick **Terminal**. Closing the pane keeps its shell, and **Reopen closed pane** brings it back (⇧⌘U in the web app, ⌘⇧T in the Mac app). In the Mac app, if a program is running, Visor asks first, and closing ends it. See [closed panes](/docs/using/panes/#closed-panes-and-restarts). Code view shares the same shell [beside a file and type test commands](/docs/using/code/#terminal-and-test-commands).

In the Mac app, hold ⌘ and click a web address or a file path to open it in its default app. File paths work when the terminal runs on the same Mac, and an app or script that would run shows in Finder instead. Right-click for **Open link** or **Open file**, to copy the address or path, and for **Bigger text**, **Smaller text** and **Usual text size**. The iPhone app has [keys and snippets you can arrange](/docs/using/iphone/#terminal-keys).

### Rex

[Rex](https://www.superlogical.com/rex) is a separate terminal app that keeps your terminal sessions running, and you install it yourself. The Mac app and the web app show its windows as [panes](/docs/using/panes/#rex-windows), and the iPhone app lists them under **Terminal**, from this computer and your [linked instances](/docs/settings/instances/#name-and-switch-instances).

In this clip a server is stuck. Claude Code, in a Rex session on the Mac, asks how to fix it and gets its answer from the iPhone. The iPhone then splits off a new pane, drags panes to new places and restarts the server with a saved snippet.

<video controls muted playsinline preload="none" width="1920" height="1200" poster="/clips/rex.webp" aria-label="A stuck server, found in Rex on the Mac and restarted from the iPhone">
  <source src="/clips/rex.mp4" type="video/mp4" />
</video>

### Chat view for agent CLIs

When the terminal runs Claude Code, Codex, Pi, OpenCode or Antigravity, its agent icon flips the terminal into a chat view of that agent's own session. You see your messages, its replies and tool calls, and its thinking in faint text above the reply. In the Mac app the icon sits in the pane's header. In a Rex window split into several panes, the Mac and web apps put it on each one. The terminal keeps running under the chat.

This clip flips Claude Code, Codex, Pi and OpenCode into chats, then gives Claude Code a message. Its terminal has the same message and answer.

<video controls muted playsinline preload="none" width="1920" height="1200" poster="/clips/agents.webp" aria-label="Four coding agents in one Rex window, each switching from its terminal to a chat">
  <source src="/clips/agents.mp4" type="video/mp4" />
</video>

A message you send from the chat view waits above the composer until the agent takes it, which for a busy agent can be a while. With Claude Code the chat shows its own queue, so messages you queue in the terminal are there too. If Claude Code puts a queued message back in its input box, the chat says it goes with your next message. In a Rex pane running Claude Code, Visor types each part of a message only once Claude Code shows the part before it, so an attached image arrives as an image. On a busy machine that can take a few seconds. A message Claude Code never takes shows an error and goes back into the composer. While Claude Code has a question or a permission prompt open, Visor doesn't type messages into it and asks you to answer that first.

When Claude Code asks for permission in a Rex pane, the chat shows the command, file or plan it asks about, with **Allow** and **Deny**. **Allow** picks the first yes in Claude Code's own menu. For a plan, that choice also turns on auto mode.

Thinking shows whenever the agent writes it to its transcript, which its own settings decide, whatever **Show thinking** says. Long thinking folds to its first lines until you open it.

The thinking level and `/thinking` set how hard the agent thinks with its own command. On the web and the Mac it's the **Thinking level** chip; on the iPhone it's the **Thinking** row at the top of the model chip's sheet, as in Visor's own chats:

| Agent       | What it changes                                                                                            |
| ----------- | ---------------------------------------------------------------------------------------------------------- |
| Claude Code | `/effort`: low, medium, high, xhigh or max. Claude Code also keeps it as the default for its new sessions. |
| Pi          | `/thinking`: off, minimal, low, medium, high, xhigh or max.                                                |
| Codex       | Opens `/model` in the terminal, where Codex picks the reasoning effort after the model.                    |
| OpenCode    | Opens `/variants` in the terminal, since each model has its own variants.                                  |

The level shown is the one the agent last wrote down. Claude Code records it with each reply, and Pi when it changes. Until it does, the chip on the web and the Mac reads **unknown** and the iPhone's model chip shows no level. `/thinking` on its own opens the agent's picker in the terminal. Antigravity has no thinking control in chat view.

Typing `/` in the chat view, or in the iPhone's terminal composer, lists the agent's own commands. One that opens something in the agent, like `/model` or `/resume`, switches to the terminal to show it. Type a letter after `/` to find the agent's skills and custom commands in the pane's directory. Visor sends each one the way that agent runs it: `/name` for Claude Code and OpenCode, `/skill:name` for Pi and `$name` for Codex. When the pane's directory is a project, repository or worktree Visor knows, `@` finds its files. Antigravity has no command list Visor can read.

When the session has started subagents, the switcher at the chat's top right lists the main session and each subagent, with what it was asked and whether it's running, done, failed or stopped. Claude Code, Codex, OpenCode and Antigravity record their subagents. Pi doesn't. For Claude Code the switcher also lists the session's five latest workflows, each with its agents and how many have finished. Picking an agent shows its transcript to read, without the composer, which comes back with the main session.
