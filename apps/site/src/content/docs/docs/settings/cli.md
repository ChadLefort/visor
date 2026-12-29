---
title: The visor CLI
description: Use Visor's own command-line tool in your terminal for chats, worktrees, GitHub, AI usage and dev servers.
---

`visor` is Visor's CLI. The app runs it internally via `visor managed` to prepare worktrees and dev servers, and you can run the same binary in your terminal for chats, worktrees, pull requests, AI usage and local dev servers.

The desktop app and [the terminal download](/docs/install/terminal/) come with their own `visor`, and source checkouts build one. Visor always executes that copy or [your custom binary](#using-your-own-visor), never an arbitrary `visor` on your PATH.

## Put it on your PATH

In the desktop app, click **Use in Terminal and add its skill** beside `visor` in setup's Tools step (or revisit it via Settings, Account, **Run setup again**). This symlinks `~/.local/bin/visor` to the bundled binary so it stays current with app updates, without replacing an existing file, and copies the `visor-cli` skill into your skills folder unless you have your own skill of that name. Setup leaves the button out when your shell already finds a `visor`. If `~/.local/bin` isn't on your PATH, add it to your shell profile:

```sh
export PATH="$HOME/.local/bin:$PATH"
```

From a checkout, build and link it:

```sh
bun run cli:build
bun run cli:install      # links apps/cli/dist/visor into ~/.local/bin and adds the visor-cli skill
bun run cli:uninstall    # removes only this checkout's link, and the skill if you haven't changed it
```

Set `BIN_DIR` to link elsewhere. Open a new terminal and run `visor` for the terminal UI or `visor --help` for commands. Delete `~/.local/bin/visor` to remove the app's link. To remove the skill, run `visor skill remove visor-cli` first.

To let `visor wt create` `cd` your shell into the new worktree outside Rex, source the wrapper in your shell profile:

```sh
source ~/development/visor/apps/cli/bin/visor-wrapper.sh
```

## Terminal UI

Running `visor` with no arguments opens Home beside a section rail: Home, Chat, GitHub, Worktrees, AI usage and Tools. On a new profile it opens [setup](/docs/install/first-launch/#in-the-terminal) first. In a pipe or a script it only says that it needs a terminal window.

- **Home.** Shows what needs you, the worktrees that are running with their ports, and each provider's fullest usage limit. What needs you is pull requests to merge, fix or review, and chats waiting for your answer. `Enter` or a click opens any row, and `r` reads everything again.
- **Chat.** Starts a chat in this project (`n`) or opens one that's already going. See [Chat](#chat).
- **GitHub.** Lists the pull requests waiting for your review, your own, and recent Actions runs, with the selected one beside the list. See [GitHub](#github).
- **Worktrees.** Lists this repository's worktrees with what runs in each. See [Worktrees](#worktrees).
- **AI usage.** Shows how much of each provider's limits you've used. See [AI usage](#ai-usage).
- **Tools.** Frees ports, upgrades packages, installs everything again, changes the theme and runs setup again. See [Tools](#tools).
- **Navigation.** `j` and `k` move on the rail, section letters jump directly, `Enter`, `l`, `Tab` or `Ctrl-L` enter the pane, and `Ctrl-H` or `Tab` return. On a pull request `Tab` switches between its tabs instead. Backing out of a section's root view returns to the rail.
- **Shortcuts.** `Space` or `?` lists what this page can do and the sections, each with its key, so `Space g` opens GitHub from anywhere. `q` on the rail quits, and so does `Ctrl-C` on every page but a chat, where it first stops or closes what's open.
- **Go to.** `Ctrl-P` finds a section, chat, pull request or worktree by name and opens it.
- **Mouse.** Click the rail, any row, or a key in the bottom line.
- **Compact layout.** Terminals narrower than 80 columns or shorter than 20 rows collapse the rail into a menu. Direct subcommands like `visor usage` open standalone without the rail.

The terminal UI inherits your Visor theme (including custom themes). On Auto, and when Visor isn't running, it follows your terminal's background, or draws in One Dark if the terminal doesn't say. Theme on the Tools page changes the theme in both the CLI and app. Its icons need a [Nerd Font](/docs/install/terminal/#icons).

## GitHub

The GitHub section uses the `gh` CLI, so sign in there first. It shows the repository of the folder you're in. Press `R` to pick another.

- **Moving around.** `j` and `k` move through the list, and the pull request or run beside it follows. `Enter` or `l` moves into it and `h` goes back. `Ctrl-E` hides the list, and it stays hidden the next time. In a window under 100 columns, the list and the pull request take turns. `/` finds a pull request or run in the list. You can also click anything.
- **Reading a pull request.** Overview has the description, checks and comments. `Tab` switches to Changes, which lists the files. `Enter` folds a file or a check open and closed. A check opens on the last lines of its log up to the error, and `v` shows the whole log. A pull request whose branch has a worktree here links it at the top, and `w` opens it.
- **Acting on it.** `a` approves someone else's pull request. `m` merges yours once it's ready, the way the repository merges by default. Both ask first. `c` starts a chat with the pull request linked, `f` starts one to fix the failing checks on yours, and `o` opens it in your browser.

## Worktrees

The Worktrees section lists the worktrees of the repository in `visor config`, or of the folder you're in. It shows the main checkout and the worktrees in `<repo>.worktrees` or the folder your config names, and leaves out any you made elsewhere. The ones with services running come first, and the ones whose pull request has merged come last.

- **What each one shows.** `Enter` unfolds a worktree: where it runs, how many files aren't committed, its path, its services, its pull request, and its ticket if your CLI has a Jira screen. A service running on this computer unfolds to the end of its log, and `o` opens it in your browser.
- **Services.** `s` starts or stops them. On one service's row it starts or stops only that one. The bundled `visor` knows one kind of service, the dev server of a project with `astro` in its root `package.json`. For any other, [use your own `visor`](#using-your-own-visor).
- **New worktree.** `n` makes one. Type a name for a new branch, or pick one you have or one on origin. With devvm installed, it then asks where the worktree runs: this computer, or [its own VM](/docs/using/vms/). That VM has its own copy of the project with its packages, but not untracked files such as `.env` unless your `visor` names them. A slow start or install keeps going when you leave the page. `R` tries again when the worktree couldn't be made, and finishes a VM that says it isn't ready, such as after you quit partway. If only the install on this computer failed, the worktree stays in the list with the error. Press `t` for a shell there and install again.
- **Removing one.** `x` asks first and says how many files would be lost. If the worktree has its own [VM](/docs/using/vms/), its commits come back to the worktree's branch first. If they can't, or the VM has changes that aren't committed, nothing is removed. Then `x` stops the worktree's services and deletes that VM and the worktree. The branch goes too only if you choose that, and Git keeps one that isn't merged.
- **From a worktree.** `c` starts a chat in it and `t` opens a shell there, inside its VM if it has one. Git works there. It doesn't in a VM from Visor 0.3.0, which shares the worktree's folder, so use Git in a shell on your computer for those.
- **Local addresses.** `s` on the last row turns the proxy behind the `.localhost` names on and off. The proxy needs Docker running. The row also lists names nothing uses any more, which `x` removes.

## Chat

`visor chat` opens Visor's chats in your terminal, for the project of the folder you're in. They're the same chats the app shows. Start one here and finish it there, or leave both open and watch the same reply arrive. Visor has to be running on this computer and signs you in with its [device sign-in](/docs/install/signing-in/#device-sign-in), like the desktop app.

```sh
visor chat                      # a new chat in this project
visor chat "Fix the login page" # start it with a message
visor chat --continue           # this project's last chat
visor chat --resume             # pick a chat from the list
visor chat -p "What changed?"   # print the reply and exit
```

| Option                | What it does                                                                     |
| --------------------- | -------------------------------------------------------------------------------- |
| `-p`, `--print`       | Send the message, wait, print the reply and exit                                 |
| `-c`, `--continue`    | Go on with this project's last chat                                              |
| `-r`, `--resume`      | Pick a chat from the list                                                        |
| `--session <key>`     | Go on with the chat with this key                                                |
| `--model <model>`     | Pick the model, like `opus`, `opus:high` or `anthropic/claude-opus-5-6`          |
| `--thinking <level>`  | `off`, `minimal`, `low`, `medium`, `high`, `xhigh` or `max`, if the model has it |
| `-n`, `--name <name>` | Name the chat                                                                    |

- **Files.** `@path` as its own argument attaches a file or image: `visor chat @src/login.ts @error.png "Why does this fail?"`. A text file in the chat's folder goes in whole. One that's too big (64 KB for all of them) or isn't text goes in by its path, for the agent to open. A file from elsewhere goes in as a copy. When there's no such file, `@` means what it does in the message box, like a model or a subagent.
- **Pipes and scripts.** Piped text is attached to your message as a file, as in `git diff | visor chat -p "Review this"`, so an `@` in it doesn't count as a mention. Without a message, the piped text is the message. In a pipe or a script, `visor chat` prints the reply without `-p` too. With a message, it waits up to 10 seconds for piped text to start, then goes on without it. Add `< /dev/null` in a script to skip that wait.
- **When there's no reply.** If the chat fails, is stopped or asks you something, or its VM stops, `-p` says why and exits with 1. The error also has the command that opens the chat.
- **It's still a chat.** One you start with `-p` shows in Visor like any other, and `Ctrl-C` only stops waiting for it. Put `--` before a message that starts with a dash.

A new chat works in the folder you're in. Click the branch under the message box, or type `/where`, to run it somewhere else: a new or existing worktree, another project, any directory, or no directory. `/worktree` picks a new worktree straight away. With devvm installed, the same list picks whether the chat runs on this computer or in a [VM](/docs/using/vms/#run-a-chat-in-a-vm), and can make a new one. To link tickets, pull requests, and a todo or calendar event to the chat, click **Link** or type `/link`. With Vim keys on, `Esc` and then `Space f` or `Space L` open the same lists.

The window has the conversation in the middle, your chats on the left and the details panel on the right. Once a chat has started, the panels open by themselves when there's room, chats from 150 columns and details from about 100. In a smaller window they open over the conversation. On a new chat, `Ctrl-E` shows your chats. If you hide the chats with `Ctrl-E`, they stay hidden the next time you open `visor chat`, until you show them again.

- **Message box.** Markdown and `!` commands are colored as you type, and `Shift-Enter` carries on a list, checkbox or quote. `@` names a file, a linked Visor, a subagent, a model, a workflow or a council. `/skill:` runs a skill, and `/btw` asks a side question in a chat of its own. If you're already writing something else when it starts, you stay where you are, and `Ctrl-P` finds the side chat. `Ctrl-B` there goes back.
- **Images and files.** Drag an image onto the terminal or paste its path, press `Ctrl-V` for one you copied, or type `/attach` with the path of any file. The path of a file that isn't an image goes in as text when you drag or paste it, and `Ctrl-S` attaches the file instead until you change that text. It takes the same types, sizes and numbers of images and files as the app. Click one to open it, and take it off with its `×` or with `Backspace` at the start of the box. In the conversation, `Enter` or a click opens an image in your default viewer and any other file in your browser, where you need to be signed in to Visor. `Ctrl-V` can't read a copied image on Linux, and subagents take text only.
- **Quotes.** Press `r` on a message to quote it, or select part of it first. The quote waits above the message box and goes with your next message. `x` removes it.
- **Drafts.** What you typed, quoted, attached and set aside in each chat is there when you come back to `visor chat`, until you send it. Two terminals open at once keep their own drafts. A new chat also keeps where it runs, its links and its model. If its worktree, project or VM is gone, Visor says so and asks you to choose again.
- **Vim keys.** They follow the app's setting, and `/vim` turns them on or off in both. With them off, `Esc` moves to the conversation and `i` brings you back to write. A new chat has no conversation yet, so use `Ctrl-P` for its commands. In a pop-up list, `j`, `k`, `g`, `G`, `Ctrl-D` and `Ctrl-U` move, `/` searches, and `Esc` goes back to the list, then closes it. With Vim keys off, you can type to search right away.
- **Search.** `Ctrl-P` finds chats, archived ones too, and your projects, chat actions and commands. From two letters it also finds Jira tickets and pull requests. `Enter` opens a chat, a ticket or a pull request there, or starts a new chat in a project.
- **Work.** `Space w` lists your Jira tickets and [todos](/docs/using/planning/). Search it, and open one to read it before you start it with `s`. One that already has work going opens that work, and `Tab` shows the ticket or todo instead. Todos can be added, edited, marked done and deleted there, with their due date, repeat, project, workflow, model and links. A weekly repeat asks for its days.
- **Tool calls.** Each one is a line. Press `Enter` or click it to see what it ran and what came back, with commands, files and output in color. `O` opens or closes all of them, and `v` shows a long one in full. While a `!` command runs, `x` on it or **Stop command** stops only that command.
- **Hand-offs.** When a chat couldn't start on another instance, the message says why. `Enter` tries again and `m` uses that instance's default model.
- **Saved work.** An artifact shows as a card where the agent saved it, also one the apps show in the chat. `Enter` or a click opens it in your browser, and so do Claude artifacts and chats started on another instance.
- **Older messages.** They load as you scroll up, and `g` goes to the top of what's loaded.
- **Turns.** In the conversation, `]]` and `[[` go to the next and previous turn. `t` lists the turns, and you can search them.
- **Waiting messages.** What you send during a reply waits above the message box. `Enter` sends one now, `x` takes it back and `a` sends them all, or use the buttons.
- **Details.** `Space d` shows or hides the panel, and so does `Ctrl-D` in the message box. `H` and `L` switch between Details, Changes and History. Details has the description, stages, whole checklist, stage results, artifacts, workspace and usage. `Enter` or a click folds a section, opens a link, or shows a long text in full. A linked todo opens in the terminal. Until the chat's worktree is made, `Enter` on Project changes it, for the chats where the app allows it. `Enter` on a changed file or a commit opens its diff.
- **Tickets and pull requests.** They're at the top of Details with their Jira status, review and checks. `Enter` opens a pull request in the CLI's own GitHub screen, over the chat. `Esc` brings you back, and `o` there opens it in your browser. It uses the `gh` CLI. A ticket opens in your CLI's Jira screen if it has one, and otherwise on Visor's page in your browser, which has to be signed in to Visor. On Checks it lists each check, and `Enter` opens its log. `y` copies the ticket's key or the pull request's number, and `Y` copies its link. `/pr`, `/jira` and `/code` open the pull request, the ticket and the code view.
- **Links.** Click a link in the conversation to open it, or press `b` to pick one from a list. Pull requests and tickets open as they do from Details, and other links in your browser.
- **Thinking.** `/thinking` shows or hides thinking in every chat, the same setting as in the app. `/thinking high` sets this chat's level, and `Space T` lists the levels.
- **Lists.** `/progress` opens or closes the checklist and subagents above the message box. `/context` shows what fills the context.
- **Comments on a diff.** `j` and `k` move through the lines, `v` picks a range and `r` writes a comment. You can click or drag too. `Enter` adds the comment to your next message and `Ctrl-O` sends it now, with any others that wait. They wait above the message box, where `Enter` changes one and `x` removes it. `s` sends the whole review, with an overall note if you want one. A comment on a commit names that commit. One you leave half-written is there when you comment on the same lines again.
- **Threads.** Your sent comments and the agent's stay on their lines in the diff with their replies, and the open ones are listed as **Review** above the message box. `Enter` or a click there goes to the line. `n` and `N` step through a file's comments. On one, `R` replies, `o` opens its conversation, `x` dismisses it, and `c` resolves one the agent left. A reply you add to your next message waits on its thread and goes out with the chat you wrote it in, and other chats' diffs say which one that is. A comment on lines the diff doesn't show is listed above it. The terminal and the app each keep the comments you sent from there, and both show the agent's.
- **Staging.** Changes lists staged and unstaged files under the branch and how far it is ahead and behind. `s` stages or unstages a file, `a` does all of them, and `x` discards a file's changes after showing what you'd lose. You can also click the mark before a file, or **Stage all**. `t` selects a file, and then `s` and `x` act on every selected one until `Esc` clears them. Right-click a file for its menu.
- **Viewed files.** `w` marks a file as viewed, in its diff or on its row in Changes, and `w` again takes the mark off. The file gets an eye, Changes counts them, such as "3 of 12 viewed", and the diff's title shows the number beside an eye. As in the app, a mark goes away when the file changes again, and new files Git doesn't track yet can't be marked. The terminal and the app each keep their own marks.
- **Hunks.** `S` on a file, or in its diff, shows its hunks. `j` and `k` move between them, `s` stages or unstages one, and `x` discards one after asking. `a` does the whole file, `Tab` switches between staged and unstaged, and `q` goes back.
- **Committing.** `c` opens the message box for a commit message. `Ctrl-O` writes one from what's staged, `Ctrl-T` picks the model that writes it, `Enter` commits, and `Ctrl-C` leaves with the message kept. The message is locked while it's written or committed. If a hook refuses, you see what it said and keep the message. `u` undoes the commit.
- **Pushing and more.** `P` pushes and `p` pulls, both after a preview. `m` lists everything else, such as rebasing onto main, discarding all changes or asking Visor to commit. The preview says what a step would lose, and always starts on **Cancel**. If the checkout changed since the preview, **Retry** previews it again.
- **Comparing.** `v` picks what Changes compares with: the working tree, main, the base branch or a commit. In History it compares the chosen commit with the working tree.
- **Commits.** In History, `r` or a right-click lists what you can do with a commit: check it out, branch from it, merge, rebase, cherry-pick, revert or reset to it, copy its SHA or ask Visor about it. Your own commits can also move past or join the one next to them. Branches and tags on the commit are listed last, each with its own actions. `/` finds a commit by SHA, message or author, and older commits load as you scroll.
- **Conflicts.** A rebase or merge that stopped shows above the files. `V` asks Visor to resolve the conflicts, `s` marks a file resolved, `C` continues and `A` aborts.
- **Status line.** Click the model or thinking level to change it. Click the context to see what fills it, or an account limit to see when each one resets.
- **Subagents.** They're listed above the message box while they work. Open one to read its conversation, steer it, or resume it once it's done.
- **Runs.** A [split](/docs/using/orchestration/#the-split-card) is listed above the message box until you start it. `Enter` changes a part, `a` adds one, `x` removes one, and `Ctrl-Y` or the button starts them. If an instance can't take its part yet, the list says why and the split can't start until it can. After that the list shows how far each run is. Open one to go to its chat, or press `m` to move it to another instance and `x` to stop it. A run on another instance opens there, in your browser. In the list, `c` carries a run on and `b` combines finished runs into one stack.
- **Councils.** A [council](/docs/using/councils/) is listed there too, with its request, workers and reviewers to change before you press `Ctrl-Y`. Open a member to read what it's doing. In the report, `Enter` ticks a finding and `f` puts the ticked ones in the message box for you to send, or all of them when none is ticked. When a council makes changes, pick what lands on your branch and press `Ctrl-Y`.
- **Stages.** When a stage waits for your approval, `Ctrl-Y` or the button starts it. `Enter` never does.
- **Questions.** Choices replace the message box. Pick one by number, or write your own answer. If one comes up while you have a message written or something attached, nothing is picked until you press `↓`, and your message comes back afterwards. An answer you're writing is kept until the question is answered or gone, even if you quit.
- **Chat actions.** `Space r` lists what you can do with the open chat: pin, snooze, archive, rename, move to a project, copy its ticket key and links, link and remove, and on staged work, continue as a chat or mark done. In the chat list, `r`, a right-click or `⋯` opens the same menu for the selected chat. `Esc` goes back a step. The search has these actions too.
- **Needs you.** The top of the chat list has everything the app's **Needs you** has: chats waiting for you, pull requests to merge or review, failing checks, due todos and events, and work on linked instances. `Enter` opens a chat, ticket, todo or pull request in the terminal, and anything else in your browser. The first seven show, and a row such as **Show 3 more** opens the rest. On a row that isn't a chat, `r` or a right-click offers **Dismiss** and **Don't suggest this**, which [hide it as in the app](/docs/using/sidebar-and-needs-you/#dismiss-a-row). `Space y` lists them all, with the dismissed ones to bring back.
- **Projects.** Other projects' chats are grouped under their project's name, below the project you're in. `h` folds the group you're in, and `Enter` or a click on its name folds or opens it. Folded groups stay folded the next time you open `visor chat`.
- **Pinned and snoozed chats.** Each has its own group in the chat list. A snoozed chat shows when it comes back, and **Unsnooze** wakes it early.
- **Order.** `K` and `J` move the chat with the cursor up or down in its group, and so do **Move up** and **Move down** in its menu. The app shows the same order.
- **Several chats.** `t` in the chat list selects a chat. With two or more selected, `r` in the list pins, snoozes, archives or removes all of them, marks them done, or copies their Jira keys or links. Chats that couldn't be removed stay selected, with the reason. `Esc` clears the selection.
- **Alerts.** When another chat finishes or needs you, a notice shows in the window. Click it or press `Space v` to open what it's about. To be told while you're in another window, press `Space N`: the terminal then rings its bell and sends its own notification. The switch counts for every `visor chat` window on the computer. Alerts start off and need a terminal that reports when it loses focus (in tmux, turn on `focus-events`). The terminal stays quiet when the app or a browser on your account already tells you.
- **Links.** Search for a Jira ticket, pull request, todo or calendar event, or paste a ticket key or pull request URL, and press `Enter` to link it. Press `Enter` on a linked one to remove the link. The same search links work to a new chat, and tickets, events, chats and web pages to a todo.
- **Fork.** In a chat with a repository, `/fork` copies the conversation into a Pi session and gives you the command that opens it.
- **Archive.** `Space a` archives the chat. `Space A` lists your archived chats, and `Space a` in one of them brings it back.
- **Signing in.** `/login` signs in to a [model provider](/docs/connect/models/) without leaving the chat. When no model account is signed in, or a provider turns down your sign-in, the chat says so.
- **Unavailable models.** When a provider refuses a model, the chat says why. Pick another one, or pick it again to retry it.

| Key                         | What it does                                           |
| --------------------------- | ------------------------------------------------------ |
| `Enter`, `Shift-Enter`      | Send, or add a line                                    |
| `/`, `@`, `!`               | Commands, mentions, run a shell command                |
| `Alt-S`                     | Set the message aside, or bring it back                |
| `Ctrl-V`                    | Attach the image you copied                            |
| `Ctrl-S`                    | Attach the file whose path you just pasted             |
| `Ctrl-Z`                    | Undo what you typed                                    |
| `Tab`, `Ctrl-X`             | Take a suggested reply, or dismiss them                |
| `r`                         | Quote a message, or comment on a diff                  |
| `n`, `R`, `c`, `x`          | In a diff, next comment, reply, resolve, dismiss       |
| `Ctrl-B`                    | Go back from a side chat                               |
| `Ctrl-C`                    | Cancel an edit, stop a reply, clear the text, or leave |
| `x` on a running command    | Stop only that command                                 |
| `Ctrl-P`                    | Search chats, tickets, pull requests and commands      |
| `Ctrl-H`, `J`, `K`, `L`     | Move between the panels                                |
| `Ctrl-E`, `Ctrl-G`          | Chats, changes                                         |
| `Space d`                   | Details, or `Ctrl-D` in the message box                |
| `s`, `a`, `x`               | In Changes, stage a file, stage all, discard           |
| `S`, `t`                    | In Changes, show a file's hunks, select files          |
| `w`                         | In Changes or a diff, mark a file as viewed            |
| `c`, `P`, `p`, `m`          | In Changes, commit, push, pull, more Git actions       |
| `r`, `/`, `v`               | In History, commit actions, find a commit, compare     |
| `Esc`                       | Leave the message box, or use its Vim keys             |
| `i`                         | Write again                                            |
| `Space r`, `r` in the chats | Pin, snooze, rename, link or remove a chat             |
| `t`, `h`, `J`, `K`          | In the chats, select, fold the group, move down or up  |
| `Space y`                   | What needs you, and what you dismissed                 |
| `Space N`, `Space v`        | Turn alerts on or off, open the last notice            |
| `b`                         | Links in the conversation                              |
| `]]`, `[[`, `t`             | Next turn, previous turn, list the turns               |
| `y`, `Y`                    | In Details, copy a ticket's key or its link            |
| `Space w`                   | Your tickets and todos                                 |
| `Space f`, `Space L`        | With Vim keys, where a new chat runs and what it links |
| `Space`                     | Every other key, outside the message box               |

Leaving doesn't stop anything. Your chats keep running in Visor, and `visor chat --continue` picks up the last one. Dictation needs the app.

## Commands

Run `visor --help` or `visor <command> --help` for full options.

| Command                                                      | What it does                                                                    |
| ------------------------------------------------------------ | ------------------------------------------------------------------------------- |
| `wt create [local\|origin] <ref> [name]`, `wt remove [name]` | Create or remove worktrees, by argument or in the terminal UI                   |
| `chat [message]`                                             | Start or go on with a chat, or print its reply (`-p`). See [Chat](#chat)        |
| `gh [pr]`                                                    | Open GitHub, or a pull request by number                                        |
| `usage`                                                      | Show AI provider usage                                                          |
| `upgrade`                                                    | Upgrade a package                                                               |
| `status`                                                     | Show dev servers, setup files, env files and tool checks                        |
| `ports [range]`, `kill [port\|all]`                          | List dev servers and their ports, or stop them                                  |
| `fresh`                                                      | Remove `node_modules` and build output, then reinstall                          |
| `proxy [status\|start\|stop]`                                | Open Local addresses under Worktrees, or check, start or stop the proxy         |
| `timeline`, `config`, `completions`                          | A custom `visor`'s command history, edit the config, shell completions          |
| `licenses`                                                   | Print the licenses of the third-party code visor carries                        |
| `mcp connect`, `mcp token`, `mcp status`                     | Let other agents use Visor's tools over MCP                                     |
| `durable`                                                    | Start, stop, check or share the backend                                         |
| `auth`                                                       | [Recover your sign-in](/docs/settings/machines/#change-or-recover-the-password) |

`visor gh` targets the current repository or lets you pick one. New worktrees default to `<repo>.worktrees` beside the repo unless overridden via `worktree` in `visor config`, which opens the config file in `$EDITOR`, or in VS Code through `code` when that isn't set.

```sh
visor wt create PROJ-123              # a local branch or ref
visor wt create PROJ-123 PROJ-123-fix # ref, then worktree name
visor wt create origin PROJ-123       # from origin
visor wt remove PROJ-123-fix
```

`wt remove` with a name doesn't ask first. It refuses when the worktree has uncommitted files, and it keeps the branch.

Running `wt create` or `wt remove` without arguments opens the [Worktrees page](#worktrees). With `gh` signed in, it shows each branch's latest pull request and lists the merged ones together, so you can see which are safe to remove.

Install zsh completions:

```sh
visor completions > "$ZSH_CACHE_DIR/completions/_visor"
```

## MCP clients

`visor mcp` manages the [MCP clients](/docs/using/agent-tools/#visor-as-an-mcp-server) that may use Visor's tools, the same ones as in **Settings, Tools, skills and MCP**, under **Clients** in the Mac app and **MCP** in the web app. It asks the running Visor, which must be the installed app or the terminal download.

```sh
visor mcp connect claude              # or codex, or pi
visor mcp connect codex --tier read
visor mcp token create "My script" --tier automation
visor mcp token list
visor mcp token revoke "My script"
visor mcp status
```

- **`connect`.** Makes a client named for the agent and writes that agent's entry for Visor's endpoint, with the client's token in the `Authorization` header. Claude Code is added through `claude mcp add` at user scope, so the token is briefly visible to other local users in the process list. Codex gets a `[mcp_servers.visor]` table in `config.toml` and Pi a `visor` entry in `mcp.json`, with everything else in those files kept. Connecting again gives Codex's or Pi's entry a new token and turns it back on if it was off. It keeps what else you set there, such as tools you turned off, and the client's tier unless you pass `--tier`.
- **`token`.** `create` prints a token once for an agent you set up yourself. `--tier` is `read`, `act` (the default) or `automation`. `revoke` stops a client's token at once. `--json` prints one line of JSON.
- **`status`.** Shows the endpoint, whether it answers, and the clients. With a client's token in `VISOR_MCP_TOKEN`, it also says whether Visor takes that token and how many tools it gets.

## Tools

- **Ports in use.** Lists the dev servers listening on this computer, with the worktree or folder each runs in and when it started. `Enter` shows the command, process id and folder. `x` frees the port after asking, which stops the whole process, so any other ports it holds are freed too. `visor kill` opens this page, and `visor kill 3000` frees a port right away.
- **Upgrade a package.** Lists the project's packages, the ones behind first. Pick one to read what changed, then press `Enter` to choose a version. `visor upgrade` opens this list.
- **Fresh install.** Deletes `node_modules` in the current folder, every `node_modules` and `out-tsc` folder in `packages` and `apps`, and the Nx cache if there is one, then installs again. It asks first, and shows its progress on the page. `visor fresh` starts right away without asking.
- **Theme.** Shows each theme as you move through the list. `Enter` keeps it, for the app too.

`r` looks for ports again.

## AI usage

`visor usage` mirrors the app's Usage page, showing the primary limit to watch followed by each provider's usage windows sorted by fullness with reset times. Press `r` to read them again and `m` to show hidden windows. Anthropic results cache for one minute and back off on rate limits to avoid exhausting account-wide quotas.

It reads Anthropic, Claude Code and every signed-in Pi provider supported by [pi-usage](https://github.com/narumiruna/pi-extensions/tree/main/packages/pi-usage). It refreshes Claude Code's login before it expires when that login is in a credentials file, as on Linux. On a Mac the login is in the Keychain, which `visor` only reads, so Claude Code has to refresh it. Disable `anthropic` or `claude-code` via `ai_usage` in `config.json`. When Settings, Providers reads GitHub Copilot usage from an organization, `visor usage` uses that same GitHub CLI login. See [Copilot through an organization](/docs/connect/models/#copilot-through-an-organization).

## What it offers Visor

Visor asks `visor capabilities` once per CLI build which features it supports, and shows a feature's UI only when the CLI offers it:

- **Workspaces.** `visor managed` prepares worktrees and dev servers.
- **Environment checks.** `visor status` checks a repository's env files.
- **Skills.** `visor skill` installs and updates the [bundled skills](/docs/install/first-launch/#7-skills) for setup and Settings.
- **VMs.** `visor vm` makes and runs [devvm VMs](/docs/using/vms/) for chats, tickets, crons and worktrees.
- **Deploys.** GitHub's Deploy tab, for a CLI that defines deploys.

Every build offers all of these except deploys. An older CLI offers only what it knew when it was built, and one whose answer this Visor can't read gets none of this extra UI. `visor` also selects the worktree provider per repository, shown beside each project.

## Using your own visor

To run a custom `visor` binary (for custom commands or repository providers), export `VISOR_CLI_PATH` in your login shell profile (like `~/.zprofile`) and restart Visor:

```sh
export VISOR_CLI_PATH="$HOME/bin/visor"
```

- **Path rules.** Must be an absolute path to an executable file (use `$HOME`, since Visor doesn't expand `~`). Relative paths, directories or missing files error without falling back to the bundled copy or PATH.
- **Scope.** Visor uses your binary everywhere (`visor managed`, providers, deploys, AI usage) and re-probes `visor capabilities` automatically after rebuilds.
- **Isolation.** Chat shells don't receive `VISOR_CLI_PATH`, `VISOR_CLI_ENTRY` or `VISOR_CLI_OUT`. Sandboxed chats can't reach the executable.
- **Deploy restriction.** Agents can never run `deploy` or `deploy-json` through your `visor`, symlinks to it, PATH copies or source runs via `bun`, `node` or `tsx`. Don't place a renamed copy where agents can run it; trigger deploys from the Deploy tab.

Visor calls `visor capabilities`, `visor managed provider` and `visor skill` on your binary, plus `visor deploy-json` when it offers deploys. While Visor runs your binary, Settings, Projects has a **Visor CLI** card with its name, version, path and capabilities. No card means Visor is on its bundled copy. The card also appears when something is wrong with either one, and says what.

## Where it keeps its files

The CLI stores its config in `~/.config/visor/default/`, separate from the app profile in `~/.config/visor/`. Unsent chat drafts are in `~/.config/visor/chat-drafts/`, in files only you can read.
