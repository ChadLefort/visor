---
title: Conversations
description: Write messages, run shell commands, mention models and instances, and use shortcuts and the terminal.
---

![A ticket's conversation waiting at the Branch stage, with the stage bar, the agent's research, a Start Branch button and the ticket details panel](../../../../assets/screenshots/conversation.webp)

## App shortcuts

Off macOS, use Ctrl instead of ⌘. Settings, Keyboard changes or disables shortcuts.

| Key | Action                                                                                    |
| --- | ----------------------------------------------------------------------------------------- |
| ⌘P  | Open the command palette for chats, tickets, projects and actions                         |
| ⌘E  | Toggle sidebar                                                                            |
| ⌘D  | Toggle run details                                                                        |
| ⌘F  | Focus conversation; on GitHub, Jira, Crons and Board, focus the page filter               |
| ⌘B  | Toggle the desktop browser                                                                |
| ⌘G  | Toggle diff                                                                               |
| ⌘T  | Toggle terminal in the desktop app; browsers keep this for a new tab, so use Ctrl+` there |

### Vim navigation

With Vim mode on, Space is the leader outside text boxes and in normal mode in the composer and one-line fields. The Code view has its [own leader keys](/docs/using/code-editing/).

| Sequence                          | Action                                              |
| --------------------------------- | --------------------------------------------------- |
| Space Space or Space `f f`        | Find files                                          |
| Space `/`                         | Search code                                         |
| Space `:` or Space `o`            | Open palette                                        |
| Space `e`                         | Toggle sidebar                                      |
| Space `t`                         | Toggle terminal                                     |
| Space `g`, `d`, `b`, `z` on a run | Diff, details, browser, focus                       |
| Space `a` on a run                | Archive or unarchive it                             |
| Space `f`                         | Filter a list                                       |
| Space `?`                         | Show all keys                                       |
| Shift+H / Shift+L                 | Previous / next tab, or back / forward without tabs |
| Ctrl+O / Ctrl+I                   | Back / forward                                      |
| `i`                               | Focus the composer in insert mode                   |

Which-key appears at the bottom right after a short pause on a leader sequence. It waits until the next key, Escape or a click.

In a picker such as the palette, the finder or the Jira page's boards, Esc enters normal mode. Then `j`, `k`, `gg` and `G` move through results; `q` or Esc closes it. `w`, `b`, `e`, `x`, `dw`, `ciw`, `cc` and `u` edit its search.

## Write a message

![A new chat in a project, with the folder path and the choice between In the folder and New worktree above the composer](../../../../assets/screenshots/new-chat.webp)

The composer formats Markdown as you type: bold, italics, strikethrough, inline code, fenced code blocks, quotes, lists and links. Code blocks use Dark Plus highlighting for the fence language. Markers hide until the cursor enters their text; the sent content is still Markdown. Typing a backtick over selected words makes them code. Sent messages render the same way.

On desktop, Enter sends and Shift+Enter adds a line, continuing a list or quote. On an empty item, it ends the list or quote. On phones and iPads, Return adds a line; use the send button, or ⌘Return on an iPad keyboard.

Conversation links open in a new tab. In the desktop app, links to other sites open in your default browser.

### Start a chat where it works

A new chat's composer starts with a row of chips above the text. The first, **Where**, chooses where Visor works. Its menu opens upward, or as a sheet on a phone.

- In a project: **In the folder** (your checkout), **New worktree** (from main, made when Visor first edits) or one of the project's existing worktrees. Each worktree shows its branch, when it was last used, the Jira ticket its branch names with its status, and its open pull request with its state. A chat in an existing worktree stays the project's chat in the sidebar.
- Outside projects: **No folder**, a recent folder, or **Choose folder…**. In the desktop app that opens your system's folder dialog; in a browser you type a path, like `~/homelab`, with folders in your home suggested as you type. The chat then works in that folder without it becoming a project, and the folder joins the recent ones on this device.

Visor checks a folder you choose before the chat starts. It must be an existing folder Visor can read. It can't be your home folder itself, a folder that holds your home or Visor's data, a system folder like `/usr`, `/etc` or `/System`, `~/Library`, or a hidden folder in your home like `~/.ssh` or `~/.config`. Links are followed first, so a link can't lead into one of those. Only you choose a chat's folder: agents, links and other instances never do. A folder that isn't a Git repository works too; the chat edits it directly and has no worktree options.

### Link a chat to tickets, pull requests, to-dos and events

Everything a new chat starts linked to shows as a chip in the row at the top of the composer, however it got there. Picking an existing worktree links the ticket its branch names at once, and its open pull request once GitHub answers. **finding PR…** shows meanwhile and never holds up sending.

**+ Link** searches your open to-dos, Visor's events from the last month to three months ahead, Jira tickets and pull requests together: the board and your open pull requests before you type, then Jira and GitHub search. A full key or pull request URL links as typed. A new chat starts with one ticket, one pull request and one to-do or event, so picking another of the same kind replaces it. Each chip has an ×, and Backspace or Delete on a chip removes it. Starting a chat from a ticket or pull request, as Linked work does, or from a to-do's or event's **Do with an agent**, fills its chip. The chat is created already linked, and Visor reads its links with the first message.

The same **+ Link** picker adds links everywhere in Visor, offering what that place can link, and marks what's already linked. Every link that can come off has the same ×, named **Remove link to** what it links.

### Link a running chat

Once a chat has started, its links live in the conversation header: chips for its Jira ticket, pull request, to-dos and events, each opening what it names, then a dashed **+ Link** with the same search. Linking a ticket replaces the chat's ticket; pull requests, to-dos and events add to the ones it has. A link shows at once, and if Visor can't save it, it comes back off with a message saying why. Hover or focus a chip for its × (always shown on touch), or right-click it for **Open**, **Open in Jira** or **Open in GitHub**, and **Remove link**. A to-do or event linked only through another, like an event's to-do, shows without an ×. With several pull requests, the header's pull request menu keeps them and removes the ones you linked. Visor hears about each ticket or pull request you link or remove at its next step, in a note the transcript doesn't show; to-dos and events reach it as linked context.

### Stash a draft

Option+S, or Alt+S off macOS, parks the draft with its text, mention chips, images and files, and empties the box so you can send something else. Once that message sends, the stashed draft comes back into the box on its own, after anything you added while it sent. To bring it back sooner, press the key again in an empty box; with a draft in the box, it swaps the two. Each conversation keeps one stash on this device, through a reload. The command palette offers the same as **Stash the draft** or **Bring back the stashed draft**. Settings, Keyboard changes the key.

### Run a shell command

Type `!` in an empty message box to enter shell mode. The prefix disappears and a **bash** badge appears. The box uses monospace text and bash highlighting. Enter runs the command; Shift+Enter adds a line. On a phone, use the send button. Backspace in an empty shell box, Escape or the **Exit shell mode** button returns to a message. Vim editing keeps working.

Commands run on the instance that owns the conversation, in its configured worktree or project folder and the same execution environment as the agent's bash tool. Container workspaces use their container, with the same host routing for Git and managed commands. Conversation sandbox boundaries still apply. These are your commands, so the agent's stage and command guard do not restrict them. Running and stopping a command require your signed-in owner session.

The command appears as your entry, with live output behind **Output**, its exit code and duration. Output keeps the last 2000 lines or 50 KB, whichever fits first. Stop it with **Stop command** on its entry, the composer's stop button or Ctrl+C in the composer. Commands work while Visor responds and do not interrupt it or start a response.

By default, the completed command and its retained output enter Visor's context as a passive message for its next response. Type `!` again at the start of shell mode, or toggle the badge to **bash, not shared**, to keep that command out of Visor's context. The entry and output still persist and appear on linked devices. After a restart, an interrupted command is marked stopped and is never run again automatically.

### Interrupt a response

Messages sent while Visor is working steer it after the current step. Until Visor reads a message, its card offers **Send now** and **Cancel**.

**Send now** interrupts the current response and sends that message in the same conversation, including any images. Other pending messages and completed work stay intact. Foreground subagents belonging to the interrupted response stop with it; background subagents keep running. Cancellation cannot undo changes or external actions already completed.

With multiple pending messages, **Send all now** interrupts once and sends the selected messages together as one message, in their original order, with their images.

**Cancel** takes back the unread message without interrupting Visor and restores its text and images to the composer. Any draft already there is kept, with the restored text added below it. If Visor has already read the message, cancellation fails and the draft stays unchanged.

### Ask on the side

`/btw <question>` opens a side chat: a new chat in a drawer on the right, like a subagent's, that answers without leaving this conversation. It starts in the same project with this conversation's title, folder and latest messages as background, which Visor reads but the side chat doesn't show. This conversation gets nothing: a running response keeps going, and no message or note lands in its thread.

The drawer holds the whole conversation, composer included. **Open as a conversation** shows it in full; closing it leaves it in the sidebar's chats like any other, to reopen later. The Code view and pull request diffs open side chats too, from a comment's [Send now](/docs/using/code-review/#comment-on-code), and a PR page opens one about the PR with Ask Visor or [Guided review](/docs/using/code-review/#chat-about-a-pr). The Code view's **Side chats** button brings a closed one back beside the code.

### Pick a suggested reply

When Visor ends a turn with a choice, like which approach to take, it can offer two to four replies in a slim card above the composer, headed by the question they answer, like "Force push now?", or "Suggested replies" in older chats. The replies look like a question's answers, without numbers. Clicking one sends it as your reply, the same as typing it and pressing send. They hide while the composer has text, so you can always write your own reply instead. Only the latest turn's replies show, and they're gone once anyone sends a message.

Shift+Tab from the composer reaches them, and the arrow keys move between them. With Vim mode on they're a pane of their own: Ctrl+J from the conversation or Ctrl+K from the composer in normal mode, then `h` and `l` to move and Enter to send.

A question Visor can't go on without takes the composer's place until you answer it. Suggested replies show only in the app, not on Discord or in voice replies.

When a turn ends, or you stop it, without Visor writing anything back to you, the conversation says "The model ended without writing a reply" under your message, so ask again. Visor's thinking never shows, and suggested replies alone don't count as an answer.

### Vim in text boxes

With Vim mode on, Markdown boxes for tasks, crons, descriptions, comments and reviews start in insert mode. They use the code editor's Vim, mappings and text objects, such as `daq`. The composer uses it too. In any of these boxes, `jj` or `hh` leaves insert mode.

Esc enters normal mode, then leaves the box. In the composer, that moves focus to the conversation so motions scroll it. Enter in normal mode sends; Ctrl+D, Ctrl+U, Ctrl+F and Ctrl+B scroll the conversation.

One-line fields, such as **What needs doing?**, filters, search and Settings, use the pickers' Vim. They start in insert mode, or in normal mode when Ctrl+H/J/K/L lands on them, as the composer does. Esc, `jj` or `hh` enters normal mode, where `w`, `b`, `e`, `x`, `dw`, `ciw`, `cc` and `u` edit the text, Ctrl+H/J/K/L move to another pane, and `i`, `a`, `I` or `A` types again. Enter submits in either mode, and a second Esc clears a search. Fields in dialogs and popovers keep Esc for closing, so they type as they do with Vim off.

### Mention instances, models, subagents and files

Type `@` in the composer, including a chat's first message, to mention a linked instance, a model, a new or existing subagent, or a file. Each mention shows as a chip in the text: an instance with the badge the instance switcher shows, a model with its provider's mark, name and any thinking level, a subagent with its glyph, name and status, and a file with its type icon. Sent messages show the same chips.

- The arrow keys choose; Enter or Tab picks.
- Shift+Enter adds a line; Shift+Tab moves focus.
- Escape or the configured picker-close key dismisses suggestions.
- With the caret on a chip, it shows as typed, like Markdown's markers, so you can edit or delete it.

The message keeps each mention as text Visor reads: `@studio` for an instance, `@studio:2` for a chat this conversation started there, `@anthropic/claude-opus-5-5` for a model, with a thinking level after a colon, like `@anthropic/claude-opus-5-5:high`, `@agent:7` for a subagent and `@src/app.ts` for a file. After it, Visor adds a note of what it did as the message was sent and what the other mentions name, which the conversation's agent reads and the transcript shows as notes and cards.

Mentions are the precise way to say these things. Agents can also do them from plain words, like "ask the studio Mac to run the audit with Opus", with [`start_chat` and `delegate`](/docs/using/agent-tools/#chats-on-other-instances).

#### Models

Picking a model offers its thinking levels next. The first choice keeps the conversation's level. Typing `@opus:hi` goes straight to the level.

A message that starts with a model switches the conversation to it, through the model picker's own switch, before Visor reads the message. The status line shows the new model, the transcript notes the switch, and later messages keep it. A model this instance can't use stops the message, and the composer says why.

A model anywhere else is named for the agent, with its provider, id, name and level, for what you ask of it, like "use @anthropic/claude-sonnet-5-5 subagents for the implementation". Beside an instance mention, the model is for the chat handed to that instance, and this conversation keeps its own.

#### Instances

Instances are the other members of the [linked group](/docs/settings/instances/#link-instances). Mentioning one hands the message to it as it's sent: Visor starts a chat there with the message as its task, on the model you mention or that instance's own default, in that instance's project of the same repository when it has one. The chat gets your words without the instances the message starts with, and every other mention as plain text: an instance by its name, a model by its name and thinking level, a subagent by its name and a file by its path. Its agent reads what you asked without acting on the mentions again, and a chat started this way can't start more. A message with nothing besides the instances it starts with isn't handed off. The new chat links back, and each answer, and each time it needs you, comes back here as a report under the instance's badge, as that chat wrote it, with a link to open it there. A card under the message, like "Started on studio", opens that chat. The agent here reads that it started, so it doesn't repeat the work. It doesn't repeat the answers either: once every chat the message started has reported, it speaks only to add something, like what you asked it to do with them or where two instances disagree, and otherwise says nothing.

When the instance can't be reached or can't use the model, the card says so, with **Try again** and, for a model, a retry on that instance's default model. Visor never switches the model on its own. The `@` menu lists this instance's models, since it can't see another's; the instance you hand off to checks the model against its own.

For example: "@studio use @anthropic/claude-opus-5-5:high to run the migration audit."

#### Carry on a chat on another instance

Every `@studio` starts a new chat there, so one conversation can hand several separate tasks to the same instance. To follow up on one instead, pick it in the `@` menu: under each instance, it lists the chats this conversation started there, most recently active first, with each one's title, model and whether it's running or done. Typing `@studio:` lists only that instance's chats. Its mention reads `@studio:2`, the second chat this conversation started on studio, and shows as a chip with the instance's badge and the chat's title.

The message goes to that chat as its next message, and the card under it says "Continued on studio". The chat keeps everything it has. A model in the message, like `@studio:2 use @anthropic/claude-opus-5-5 to check again`, switches that chat to it, as the model picker does there. An archived chat stays in the list, marked archived, and picking it brings it back. A chat deleted there drops out of the list. While the instance can't be reached, its chats stay listed without how they're doing.

The chat there shows where it came from, like "from MacBook · Fix the login bug", which opens that conversation on its instance. Its answers come back here as reports, as when it started. The agent here can carry them on too, as [`start_chat`'s `chat`](/docs/using/agent-tools/#chats-on-other-instances), so "check how studio is getting on" follows up in that chat rather than starting another.

#### Subagents

The menu offers **New subagent** and named agent definitions alongside running and finished subagents. Definitions show their description and whether they come from the global Agents directory or the project's `.pi/agents`. Project definitions override global definitions of the same name. Plain chats without a project offer only global definitions. A plus icon marks a new subagent; existing ones keep their glyph and status.

Start a message with a definition, like `@Reviewer review the auth changes`, or use `@subagent inspect the tests` for a general helper. Visor adds a structured instruction asking the conversation's agent to call `delegate` with the rest of the message as its assignment and `background: true`. This uses the existing delegation tools and conversation permissions. The new subagent appears in Agents and its report arrives as a message. A model in the same message, like `@Reviewer use @anthropic/claude-opus-5-5:high to review the changes`, overrides the definition's front-matter model. The conversation keeps its own model. A definition mentioned anywhere else is a reference only.

A message that starts with an existing subagent (`@agent:7`) goes to it instead of the conversation's agent, as its sheet sends one, and its answer shows in its panel. A subagent that has finished can't take messages; the composer says so. An existing subagent anywhere else is named for the agent, which already has what it reported.

#### Files

In a project conversation, files come from that instance's FFF index, without Git-ignored files, and only those that match what you type, best matches first. Projectless chats offer none. A file goes with the message only while its chip is in the text, up to ten files. Switching projects drops picked files.

At send time, the receiving backend reads the files from the validated conversation folder. It rejects unavailable or binary files and limits context to 64 KB of text. Visor gets the contents; the sent message shows each file as a chip that opens it in Code.

### Read back through a long conversation

A long conversation opens with its latest messages. Scroll up and the earlier ones load on their own as you near them, a page at a time, without moving what you're reading. Scroll faster than they load and their shapes show at the top until they arrive. The outline's first mark jumps to the top and brings them in too.

### Manage context and panels

`/compact` summarizes the conversation to free context. Add an optional focus, such as `/compact the open review threads`. Visor inserts the summary once the conversation is idle.

Agents can load `tidy_up` through `tool_search` to clear completed checklist items and finished subagents above the conversation. Open items and running subagents remain.

## Use the terminal

The terminal uses Ghostty's emulator and your login shell, including your zsh profile. Each conversation has its own shell, starting in its worktree or project folder, or your home folder if it has neither.

Hiding the panel leaves the shell running. Shells end when the backend stops. Code can show this same shell [beside a file and type test commands](/docs/using/code/#terminal-and-test-commands).
