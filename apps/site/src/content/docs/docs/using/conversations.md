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
| ⌘F  | Focus conversation, or the page filter on GitHub, Jira and Crons                          |
| ⌘B  | Toggle the desktop browser                                                                |
| ⌘G  | Toggle diff                                                                               |
| ⌘T  | Toggle terminal in the desktop app. Browsers keep this for a new tab, so use Ctrl+` there |

### Vim navigation

With Vim mode on, Space is the leader outside text boxes and in normal mode in the composer and one-line fields. The Code view has its [own leader keys](/docs/using/code-editing/).

| Sequence                                     | Action                                                                        |
| -------------------------------------------- | ----------------------------------------------------------------------------- |
| Space Space or Space `f f`                   | Find files                                                                    |
| Space `/`                                    | Search code                                                                   |
| Space `:` or Space `o`                       | Open palette                                                                  |
| Space `e`                                    | Toggle sidebar                                                                |
| Space `w` `n`, `s` or `t`                    | Go to the rail, sidebar or top bar                                            |
| Space `w` `l`, `a`, `c`, `i` or `d` on a run | Go to the run header, conversation toolbar, conversation, composer or details |
| Space `t`                                    | Toggle terminal                                                               |
| Space `g`, `d`, `b`, `z` on a run            | Diff, details, browser, focus                                                 |
| Space `a` on a run                           | Archive or unarchive it                                                       |
| Space `f`                                    | Filter a list                                                                 |
| Space `?`                                    | Show all keys                                                                 |
| Shift+H / Shift+L                            | Previous / next tab, or back / forward without tabs                           |
| Ctrl+O / Ctrl+I                              | Back / forward                                                                |
| `i`                                          | Focus the composer in insert mode                                             |

Which-key appears at the bottom right after a short pause on a leader sequence. It waits until the next key, Escape or a click.

Ctrl+H/J/K/L move to the pane beside the one with focus. Space `w` keys go straight to an area, landing where focus last was there. Either way, the other areas dim so the one you landed in stands out. They stay dim while you move between areas, and come back when you type, press another key, click, scroll or move focus elsewhere.

In a picker such as the palette, the finder or the Jira page's boards, Esc enters normal mode. Then `j`, `k`, `gg` and `G` move through results, and `q` or Esc closes it. `w`, `b`, `e`, `x`, `dw`, `ciw`, `cc` and `u` edit its search.

## Write a message

![A new chat in a project, with the folder path and the choice between In the folder and New worktree above the composer](../../../../assets/screenshots/new-chat.webp)

The composer formats Markdown as you type: bold, italics, strikethrough, inline code, fenced code blocks, quotes, lists and links. Code blocks use Dark Plus highlighting for the fence language. Markers hide until the cursor enters their text. The message still sends as Markdown. Typing a backtick over selected words makes them code. Sent messages render the same way.

On desktop, Enter sends and Shift+Enter adds a line, continuing a list or quote. On an empty item, it ends the list or quote. On phones and iPads, Return adds a line. Send with the send button, or ⌘Return on an iPad keyboard.

Conversation links open in a new tab. In the desktop app, links to other sites open in your default browser.

### Start a chat where it works

A new chat's composer starts with a row of chips above the text. The first, **Where**, chooses where Visor works. Its menu opens upward, or as a sheet on a phone.

- In a project: **In the folder** (your checkout), **New worktree** (from main, made when Visor first edits) or one of the project's existing worktrees. Each worktree shows its branch, when it was last used, the Jira ticket its branch names with its status, and its open pull request with its state. A chat in an existing worktree stays the project's chat in the sidebar.
- Outside projects: **No folder**, a recent folder, or **Choose folder…**. In the desktop app that opens your system's folder dialog. In a browser you type a path, like `~/homelab`, with folders in your home suggested as you type. The chat then works in that folder without it becoming a project, and the folder joins the recent ones on this device.

Visor checks a folder you choose before the chat starts. It must be an existing folder Visor can read. It can't be your home folder itself, a folder that holds your home or Visor's data, a system folder like `/usr`, `/etc` or `/System`, `~/Library`, or a hidden folder in your home like `~/.ssh` or `~/.config`. Visor follows links first, so a link can't lead into one of those. Only you choose a chat's folder. Agents, links and other instances never do. Another of your instances can only make Visor clone a repository into the [clone folder](/docs/using/orchestration/#the-clone-folder) you set, for a run it sends here. A folder that isn't a Git repository works too. The chat edits it directly and has no worktree options.

### Link a chat to tickets, pull requests, todos and events

Everything a new chat starts linked to shows as a chip in the row at the top of the composer, however it got there. Picking an existing worktree links the ticket its branch names at once, and its open pull request once GitHub answers. Until then the chip shows **finding PR…**, which never holds up sending.

**+ Link** searches your open todos, Visor's events from the last month to three months ahead, Jira tickets and pull requests in one list. Before you type it shows the board and your open pull requests, and then it searches Jira and GitHub. A full key or pull request URL links as typed. Type a Jira key, like `PROJ-5011`, and the pull requests list every one whose title or branch names it, so you can tick all of a ticket's pull requests at once.

The picker stays open while you work through it. Picking a row links it and checks it, and picking a checked row takes it off again. Esc clears the search, then closes the picker, and a click outside closes it at once. A chat can link several tickets and several pull requests. The first ticket is its primary one, which names its branch and worktree, and the first pull request is the one its work is on. A new chat starts from one todo or event, so those pick like radio buttons and a new one replaces the last. Each chip has an ×, and Backspace or Delete on a chip removes it. Starting a chat from a ticket or pull request, as Linked work does, or from a todo's Start or an event's **Do with an agent**, fills its chip. Visor creates the chat already linked and reads its links with the first message.

The same **+ Link** picker adds links everywhere in Visor. It offers what that place can link and checks what's already linked. Where a place holds only one of a kind, like a todo's ticket and project, that kind picks like radio buttons and a new pick replaces the old one. A row linked in a way that place can't undo, like a todo linked through its event, stays checked and can't be picked. Every link that can come off has the same ×, named **Remove link to** what it links.

### Link a running chat

Once a chat has started, its links live in the conversation header. It has a chip for each linked Jira ticket, its primary ticket first, then its pull requests, todos and events, each opening what it names, then a dashed **+ Link** with the same search. Tickets, pull requests, todos and events each add to the ones the chat has. Taking off the primary ticket makes the next one linked the primary. A link shows at once. If Visor can't save it, it comes off again with a message saying why. Hover or focus a chip for its × (always shown on touch), or right-click it for **Open**, **Open in Jira** or **Open in GitHub**, and **Remove link**. A todo or event linked only through another, like an event's todo, shows without an ×. With several pull requests, the header's pull request menu holds them and can remove the ones you linked. Visor hears about each ticket or pull request you link or remove at its next step, in a note the transcript doesn't show, and a new chat hears about every one it starts linked to with its first message. Todos and events reach it as linked context. On a phone, **+** in the message box opens the same search.

### Stash a draft

Option+S, or Alt+S off macOS, parks the draft with its text, mention chips, images and files, and empties the box so you can send something else. Once that message sends, the stashed draft comes back into the box on its own, after anything you added while it sent. To bring it back sooner, press the key again in an empty box. With a draft in the box, the key swaps the two. Each conversation keeps one stash on this device, through a reload. The command palette has the same actions as **Stash the draft** or **Bring back the stashed draft**. Settings, Keyboard changes the key.

### Run a shell command

Type `!` in an empty message box to enter shell mode. The prefix disappears and a **bash** badge appears. The box uses monospace text and bash highlighting. Enter runs the command and Shift+Enter adds a line. On a phone, use the send button. Backspace in an empty shell box, Escape or the **Exit shell mode** button goes back to a normal message. Vim editing keeps working. On a phone, **+** in the message box turns shell mode on and off too.

Commands run on the instance that owns the conversation, in its configured worktree or project folder. They run in the same environment as the agent's bash tool. In a container workspace they run in the container, and Git and managed commands go to the host the same way. The conversation's sandbox still applies. These are your commands, so the agent's stage and command guard don't restrict them. Running or stopping a command needs you signed in as the owner.

The command shows as your entry, with live output behind **Output**, its exit code and its duration. Output keeps the last 2000 lines or 50 KB, whichever fits first. Stop it with **Stop command** on its entry, the composer's stop button or Ctrl+C in the composer. You can run commands while Visor responds. They don't interrupt it or start a response.

By default, the finished command and the output it kept go into Visor's context as a passive message for its next response. Type `!` again at the start of shell mode, or toggle the badge to **bash, not shared**, to keep that command out of Visor's context. The entry and output are still saved and show on linked devices. After a restart, Visor marks an interrupted command stopped and never runs it again on its own.

### Interrupt a response

Messages sent while Visor is working steer it after the current step. Until Visor reads a message, its card offers **Send now** and **Cancel**.

**Send now** interrupts the current response and sends that message in the same conversation, including any images. Other pending messages and finished work stay as they are. Foreground subagents that belong to the interrupted response stop with it. Background subagents keep running. Interrupting can't undo changes or outside actions that already happened.

With several pending messages, **Send all now** interrupts once and sends the selected messages together as one message, in their original order, with their images.

**Cancel** takes back the unread message without interrupting Visor and restores its text and images to the composer. Any draft already there is kept, with the restored text added below it. If Visor has already read the message, **Cancel** fails and the draft stays as it was.

### Ask on the side

`/btw <question>` opens a side chat. It's a new chat in a drawer on the right, like a subagent's, and it answers without you leaving this conversation. It starts in the same project, with this conversation's title, folder and latest messages as background. Visor reads that background, but the side chat doesn't show it. Nothing goes to this conversation. A running response keeps going, and no message or note lands in its thread.

The drawer holds the whole conversation, composer included. **Open as a conversation** shows it in full. Closing it leaves it in the sidebar's chats like any other, to reopen later. The Code view and pull request diffs open side chats too, from a comment's [Send now](/docs/using/code-review/#comment-on-code), and a PR page opens one about the PR with Ask Visor or [Guided review](/docs/using/code-review/#chat-about-a-pr). The Code view's **Side chats** button brings a closed one back beside the code.

### Pick a suggested reply

When Visor ends a turn with a choice, like which approach to take, it can offer two to four replies in a slim card above the composer. The card's heading is the question they answer, like "Force push now?", or "Suggested replies" in older chats. The replies look like a question's answers, without numbers. Clicking one sends it as your reply, the same as typing it and pressing send. They hide while the composer has text, so you can always write your own reply instead. Only the latest turn's replies show, and they're gone once anyone sends a message.

Shift+Tab from the composer reaches them, and the arrow keys move between them. With Vim mode on they're a pane of their own. Reach it with Ctrl+J from the conversation or Ctrl+K from the composer in normal mode, then use `h` and `l` to move and Enter to send.

A question Visor can't go on without takes the composer's place until you answer it. Suggested replies show only in the app, not on Discord or in voice replies.

When a turn ends, or you stop it, without Visor writing anything back to you, the conversation says "The model ended without writing a reply" under your message, and you can ask again. Visor's thinking never shows, and suggested replies alone don't count as an answer.

### Vim in text boxes

With Vim mode on, Markdown boxes for tasks, crons, descriptions, comments and reviews start in insert mode. They use the code editor's Vim, mappings and text objects, such as `daq`. The composer uses it too. In any of these boxes, `jj` or `hh` leaves insert mode.

Esc enters normal mode, then leaves the box. In the composer, that moves focus to the conversation so motions scroll it. Enter in normal mode sends. Ctrl+D, Ctrl+U, Ctrl+F and Ctrl+B scroll the conversation.

One-line fields, such as **What needs doing?**, filters, search and Settings, use the pickers' Vim. They start in insert mode, or in normal mode when Ctrl+H/J/K/L lands on them, as the composer does. Esc, `jj` or `hh` enters normal mode. There, `w`, `b`, `e`, `x`, `dw`, `ciw`, `cc` and `u` edit the text, Ctrl+H/J/K/L move to another pane, and `i`, `a`, `I` or `A` go back to typing. Enter submits in either mode, and a second Esc clears a search. Fields in dialogs and popovers keep Esc for closing, so they type as they do with Vim off.

### Mention instances, models, subagents and files

Type `@` in the composer, including a chat's first message, to mention a linked instance, a model, a new or existing subagent, a workflow, a council or a file. Each mention shows as a chip in the text: an instance with the badge the instance switcher shows, a model with its provider's mark, name and any thinking level, a subagent with its glyph, name and status, a workflow with its name, a council like "Council · co-review", and a file with its type icon. Sent messages show the same chips.

- The arrow keys choose; Enter or Tab picks.
- Shift+Enter adds a line; Shift+Tab moves focus.
- Escape or the configured picker-close key dismisses suggestions.
- With the caret on a chip, it shows as typed, like Markdown's markers, so you can edit or delete it.

The message keeps each mention as text Visor reads: `@studio` for an instance, `@studio:2` for a chat this conversation started there, `@anthropic/claude-opus-5-5` for a model, with a thinking level after a colon, like `@anthropic/claude-opus-5-5:high`, `@agent:7` for a subagent, `@workflow:research-only` for a workflow, `@council:co-review` for a council and `@src/app.ts` for a file. After the message, Visor adds a note saying what it did when the message was sent and what the other mentions name. The conversation's agent reads the note, and the transcript shows it as notes and cards.

Mentions are the exact way to ask for these. Agents can also act on plain words, like "ask the studio Mac to run the audit with Opus", with [`start_chat` and `delegate`](/docs/using/agent-tools/#chats-on-other-instances).

#### Models

Picking a model offers its thinking levels next. The first choice keeps the conversation's level. Typing `@opus:hi` goes straight to the level.

Picking a subagent offers the model it runs on next, under a heading like **Model for Reviewer**. **Its own model** comes first, beside its definition's model and level, or "This conversation's model". Picking it, or pressing Esc, leaves just the subagent. The models follow, and picking one puts it right after the subagent, then offers its levels. Typing anything else closes the step, and your words go into the message as usual.

A message that starts with a model switches the conversation to it before Visor reads the message, unless a new subagent and its task follow it straight away. See [subagents](#subagents). It uses the same switch as the model picker. The status line shows the new model, the transcript notes the switch, and later messages keep it. A model this instance can't use stops the message, and the composer says why.

Visor names a model anywhere else in the message to the agent, with its provider, id, name and level, for whatever you ask of it, like "use @anthropic/claude-sonnet-5-5 subagents for the implementation". Beside an instance mention, the model is for the chat handed to that instance, and this conversation keeps its own.

#### Instances

Instances are the other members of the [linked group](/docs/settings/instances/#link-instances). Mentioning one hands the message to it as it's sent. Visor starts a chat there with the message as its task, on the model you mention or that instance's own default. The chat runs in that instance's project for the same repository when it has one. The chat gets your words without the instances the message starts with, and every other mention as plain text: an instance by its name, a model by its name and thinking level, a subagent by its name and a file by its path. Its agent reads what you asked without acting on the mentions again, and a chat started this way can't start more. Visor doesn't hand off a message with nothing besides the instances it starts with. The new chat links back. Each answer, and each time it needs you, comes back here as a report under the instance's badge, as that chat wrote it, with a link to open it there. A card under the message, like "Started on studio", opens that chat. The agent here reads that it started, so it doesn't repeat the work. It doesn't repeat the answers either. Once every chat the message started has reported, it speaks only to add something, like what you asked it to do with them or where two instances disagree. Otherwise it says nothing.

When the instance can't be reached or can't use the model, the card says so, with **Try again** and, for a model, a retry on that instance's default model. Visor never switches the model on its own. The `@` menu lists this instance's models, since it can't see another's. The instance you hand off to checks the model against its own.

For example: "@studio use @anthropic/claude-opus-5-5:high to run the migration audit."

#### Carry on a chat on another instance

Every `@studio` starts a new chat there, so one conversation can hand several separate tasks to the same instance. To follow up on one instead, pick it in the `@` menu. Under each instance, the menu lists the chats this conversation started there, most recently active first, with each one's title, model and whether it's running or done. Typing `@studio:` lists only that instance's chats. Its mention reads `@studio:2`, the second chat this conversation started on studio, and shows as a chip with the instance's badge and the chat's title.

The message goes to that chat as its next message, and the card under it says "Continued on studio". The chat keeps everything it has. A model in the message, like `@studio:2 use @anthropic/claude-opus-5-5 to check again`, switches that chat to it, as the model picker does there. An archived chat stays in the list, marked archived, and picking it brings it back. A chat deleted there drops out of the list. While the instance can't be reached, its chats stay listed without showing whether they're running or done.

The chat there shows where it came from, like "from MacBook · Fix the login bug", which opens that conversation on its instance. Its answers come back here as reports, as when it started. The agent here can carry them on too, as [`start_chat`'s `chat`](/docs/using/agent-tools/#chats-on-other-instances), so "check how studio is getting on" follows up in that chat rather than starting another.

#### Subagents

The menu offers **New subagent** and named agent definitions alongside running and finished subagents. Definitions show their description and whether they come from a global folder or the project's `.visor/agents` and `.pi/agents`. Project definitions override global definitions of the same name. See [subagents](/docs/using/subagents/#where-definitions-come-from). Plain chats without a project offer only global definitions. A plus icon marks a new subagent; existing ones keep their glyph and status.

Start a message with a definition, like `@Reviewer review the auth changes`, or use `@subagent inspect the tests` for a general helper. Visor adds a structured instruction asking the conversation's agent to call `delegate` with the rest of the message as its assignment and `background: true`. That goes through the usual delegation tools and the conversation's permissions. The new subagent appears in Agents and its report arrives as a message.

A model right beside a subagent, before or after it with only spaces between, is the model that subagent runs on. It wins over the definition's front-matter model, and the conversation keeps its own.

- At the start of a message, `@Reviewer @anthropic/claude-opus-5-5:high review the changes` and `@anthropic/claude-opus-5-5:high @Reviewer review the changes` both start Reviewer on that model. With nothing after the pair, a model that comes first switches the conversation. A subagent that comes first, the order the `@` menu writes, starts no subagent, and the conversation keeps its model.
- Anywhere else, like "fix it, then ask @Reviewer @anthropic/claude-opus-5-5 to check", Visor tells the agent to pass that model when it delegates to that subagent.
- It works the same for `@subagent`.
- A model goes with one subagent, the one just before it when there is one. Words between a model and a subagent part them.

A message that starts with a subagent and names one other model, like `@Reviewer use @anthropic/claude-opus-5-5:high to review the changes`, runs the subagent on that model too. Plain words work as well, like "have Reviewer check it on Opus", and the agent passes the model to `delegate`. A definition mentioned anywhere else without a model beside it is a reference only.

A message that starts with an existing subagent (`@agent:7`) goes to it instead of the conversation's agent, the same as sending from its sheet. Its answer shows in its panel. A subagent that has finished can't take messages, and the composer says so. Visor names an existing subagent anywhere else to the agent, which already has what it reported.

#### Workflows

The menu lists your [workflows](/docs/settings/settings/#workflows) under **Workflows**, Default first. Typing `@workflow:` lists only workflows. A workflow mention takes effect as the message is sent, and a note above the message says what it did:

- Staged work whose first stage hasn't reported moves to the workflow and starts again at its first stage. The note says "Now follows" and the workflow.
- Staged work past its first stage keeps its workflow. The note says "Its workflow can no longer change".
- A chat in a project takes on the workflow's stages from its first stage, as a local task does when it starts. That includes a new chat's first message.
- A chat with no project takes on a workflow whose stages are all read-only, like Research only. A workflow that changes files leaves it a chat, and the note says the workflow "needs a project here".

When a message names several workflows, the first one counts. Plain words work too, like "use the Research only workflow". The agent then switches with [`choose_workflow`](/docs/using/agent-tools/#workflows-and-splits), on staged work before its first stage reports.

#### Councils

The menu lists the [councils](/docs/using/councils/) this conversation can run under **Councils**, each with its description. Typing `@council:` lists only councils. A council whose file has a mistake shows what's wrong, and you can't pick it. A message that names a council puts its card above the composer, with the rest of the message as the request. Nothing runs until you press Start. See [start a council](/docs/using/councils/#start-a-council).

#### Files

In a project conversation, the menu offers files from that instance's FFF index that match what you type, best matches first. It leaves out Git-ignored files. Projectless chats offer none. A file goes with the message only while its chip is in the text, up to ten files. Switching projects drops picked files.

When you send, the backend that receives the message reads the files from the conversation's validated folder. It rejects unavailable or binary files and limits the context to 64 KB of text. Visor gets the contents. The sent message shows each file as a chip that opens it in Code.

### Read back through a long conversation

A long conversation opens with its latest messages. Scroll up and the earlier ones load on their own as you near them, a page at a time, without moving what you're reading. Scroll faster than they load and their shapes show at the top until they arrive. The outline's first mark jumps to the top and brings them in too.

On a phone, the bar with the chat's title slides away as you scroll down and comes back as you scroll up or reach the top. Tap the title to switch chats. Under it, the bar counts the other chats that finished something you haven't seen.

### Manage context and panels

`/compact` summarizes the conversation to free context. Add an optional focus, such as `/compact the open review threads`. Visor inserts the summary once the conversation is idle.

Agents can load `tidy_up` through `tool_search` to clear completed checklist items and finished subagents above the conversation. Open items and running subagents stay.

## Use the terminal

The terminal uses Ghostty's emulator and your login shell, including your zsh profile. Each conversation has its own shell, starting in its worktree or project folder, or your home folder if it has neither.

Hiding the panel leaves the shell running. Shells end when the backend stops. Code can show this same shell [beside a file and type test commands](/docs/using/code/#terminal-and-test-commands).
