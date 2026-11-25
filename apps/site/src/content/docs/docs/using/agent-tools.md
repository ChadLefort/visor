---
title: Agent tools and sandboxing
description: What agents can use in Visor, how the sandbox and workflow guard limit them, and how to turn tools on and off.
---

## Sandbox

Ordinary conversations run without a sandbox, like the Pi CLI. A chat works in its project, its worktree or a folder you chose for it. Only you choose that folder, and Visor refuses your home folder, system folders and hidden ones like `~/.ssh` (see [starting a chat where it works](/docs/using/conversations/#start-a-chat-where-it-works)). A cron's **Run in a sandbox** switch is for jobs that read email, the web or other people's content.

Sandboxed commands use bubblewrap on Linux or `sandbox-exec` on macOS. File tools and code search refuse the same protected paths. Linux packages recommend bubblewrap, so apt and dnf install it. On Arch, use `pacman -S bubblewrap`.

### When to use it, and when not

Run a cron in the sandbox when it reads things other people wrote: mail, web pages, feeds, issue comments. Text like that can try to steer the agent, and the sandbox limits what a steered agent can take or leave behind.

Leave the sandbox off for a job that has to act as you: push a branch, open a pull request, publish a package, SSH to a machine, install tools or update the Mac. The sandbox takes those away on purpose and has no switch to hand them back. If a cron needs looser limits than these, it shouldn't run in a sandbox.

### What a sandboxed chat can still do

- Search the web and read pages, and use the network from its commands.
- Read and write files in its own chat folder, your projects and most of your home folder.
- Run commands, including `git` on a repository it has: status, diffs, commits, and reading public repositories.
- Run your scripts with `run_script`. They run outside the sandbox with their own secrets, as you wrote them.
- Use Home Assistant, and Google Workspace for the bot's own mail, calendar, tasks and contacts, without files.
- Read memory, start chats and save crons. Chats it starts and crons it saves are sandboxed too.

### What it can't read

| Protected area                                                                                                       | Exceptions                                                                                                                                                                                                                                                                                                                                                      |
| -------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Visor's profile, including `state.sqlite`, connector secrets, vault `bw` data, device credentials and control socket | `chats` stays accessible. `memory` and `scripts` are read-only, because later conversations read memory as their own notes, and scripts run outside the sandbox with secrets. `scripts/.env` stays hidden.                                                                                                                                                      |
| Other agents' and CLIs' logins                                                                                       | Hides `~/.hermes`, `~/.config/gws`, Bitwarden CLI data, Pi sign-ins and `mcp.json`, Antigravity's login and conversations, and Codex and Claude login files, wherever `PI_CODING_AGENT_DIR`, `CODEX_HOME`, `CLAUDE_CONFIG_DIR` and `BITWARDENCLI_APPDATA_DIR` put them. The rest of Pi's folder is read-only, since Visor loads the packages its settings name. |
| Headless Chrome's profile under `~/.local/share/visor`                                                               | Cookies and saved sign-ins stay hidden.                                                                                                                                                                                                                                                                                                                         |

### What it can't sign in with

A sandboxed chat has none of the logins that push or publish as you, so an agent talked into it can't send your code somewhere or act in your name:

- GitHub's and GitLab's CLI logins (`~/.config/gh`, `~/.config/glab-cli`), so `gh` acts as signed out.
- SSH: `~/.ssh`, the SSH agent, and 1Password's agent on a Mac.
- Signing keys in `~/.gnupg`.
- Git's saved passwords: `~/.git-credentials`, the credential cache, and on a Mac the Keychain, which a sandboxed command can't reach at all. That also covers logins kept only there, like Claude Code's.
- Package registries and clouds: `~/.npmrc`, `~/.yarnrc.yml`, `~/.pypirc`, Cargo's and RubyGems' credentials, `~/.docker/config.json`, `~/.aws`, `~/.azure`, `~/.config/gcloud`, `~/.kube`, Terraform's credentials and the 1Password CLI's.
- On Linux, the session bus and the keyring's sockets, where a desktop keyring answers.

So `git push`, `gh pr create`, `npm publish` and `ssh` fail in a sandboxed chat as they would on a machine you never signed in on. A token written into a repository's own `.git/config` or a project's `.env` isn't hidden. Those are the project's files, and the chat can read them.

### What it can't change

Some files open only to read, because something runs them outside the sandbox without being asked: your shell's startup files, Git's and Bun's configuration, the Antigravity server Visor starts, login items, and the folders Visor finds commands like `git` and `gh` in, Homebrew's included. So a sandboxed chat can't install a tool with Homebrew or change your `.zshrc`. Your scripts, memory and Pi's settings are read-only for the same reason.

A sandboxed command can't rename, remove or replace the folders above a protected path, since a protected file under another name would no longer be protected. Your home folder and `~/.config` are among them. What's inside them stays writable.

A sandboxed chat also can't use some tools that act on the host for it. It can't write memory, prepare a workspace or its services, drive browser tabs or devices, or delete a cron it couldn't have made. It keeps Google Workspace for the bot's mail, calendar, tasks and contacts, but not for Drive, attachments or anything else that reads or writes a file.

### What the sandbox doesn't do

The sandbox protects the known places listed above and nothing else in your home folder. A sandboxed chat can read your other files, and the network is open, so a steered agent could still send out what it can read. It can also use what the list above leaves it: your scripts, Home Assistant and the bot's mail.

On macOS it also blocks commands from reaching the DevTools ports of the browser pane and of a Chrome you configured. On Linux, bubblewrap can't close single ports, so a sandboxed command can still reach those DevTools ports and, through them, the pages and sign-ins of that browser.

On Linux the sandbox protects files and folders that exist, not their names. A sandboxed command there can create a startup file you don't have yet, like a missing `~/.zshenv`. If a startup file is a link, as Stow and other dotfile managers make them, the command can remove it and write its own file in its place. The file the link led to stays read-only. Either would run the next time your shell starts. On a Mac both are protected.

When Visor runs as root on Linux, or bubblewrap is installed setuid, a sandboxed command also gets a process list of its own, and a background job it starts ends when the command does. As root it also gives up root's privileges. It can't change a file's owner, write files another user owns (like a checkout mounted into a container), listen on a port below 1024, or run `apt-get` or `ping`. Where bubblewrap can't give a command its own process list there, as in some rootless containers, sandboxed chats run no commands at all instead of running with nothing hidden.

A sandboxed chat can't run on an Antigravity model. Antigravity has file and shell tools of its own, which run in Google's server, outside the sandbox, so a request to one is refused with "This provider's own tools work outside the sandbox, so only a conversation without one can use it, and only to answer a message. Pick another model."

### Failure and inheritance rules

A sandboxed chat stays sandboxed. Its `cron_` tools can't take a cron out of the sandbox. Crons it creates or edits and chats it starts are sandboxed too.

Without working bubblewrap, a sandboxed chat runs no commands rather than running unconfined. The cron editor reports this when the switch is on.

On macOS, launchd refuses to load a job from a sandboxed process. So a sandboxed `brew services restart` can stop a service and then fail to start it again. Leave sandboxing off for crons such as machine updates.

## Workflow guard

Staged work never merges, deploys or pushes the default branch, and Research and Branch are read-only. Within those rules, agents use their tools:

- Outside read-only stages, in chats and in a ticket's stages after Branch, `psql` runs any query, `docker` any subcommand and `curl` any method, flags or output, variables included. The only curl Visor still refuses is one to GitHub's API that deploys or merges.
- Read-only stages can redirect output into the temporary folder, run `psql` with `-c` queries that only read, list containers with `docker ps`, and fetch with `curl` when it sends nothing and writes no file. A quoted variable inside such a URL, like `curl -s "http://localhost:$PORT/health"`, is fine.
- In a read-only stage a shell command runs only when Visor knows every command in it only reads. That covers git's reads, plumbing such as `git merge-base`, `git ls-tree`, `git rev-list`, `git cat-file` and `git show-ref`, and the read forms of commands that also write: `git symbolic-ref` with one name, `git config --get`, `git tag --list`, `git stash list` and `show`, and `git worktree list`. It covers the plain file and text tools too, `test` and `[`, `nl`, `readlink`, `realpath`, `printf` without `-v`, `du`, `date` without setting the clock, `column`, `tac`, `comm` and `shasum`, and `env` or `xargs` in front of one of them.
- `$(…)` and backticks are fine when the command inside reads too, and so is a variable set first with plain words, like `base=main; git diff "$base"...HEAD`. A variable whose name is all capitals, like `PATH`, `HOME` or `GIT_DIR`, can change what a program runs. Visor refuses one unless it only picks colours, a time zone, a locale or a database connection, or sets the pager to `cat`. It also refuses arithmetic, a subscript or `test -v`, since bash can run a command hidden in the value they read. For a tool whose options decide whether it writes, like `git log "$x"`, Visor still refuses an argument that's only known when the command runs.
- A refusal names the first command Visor couldn't count as a read and why, like "Visor refused `bun install`, which isn't known to only read." It names the program, its subcommand and an option as Visor spells it, never the command's other words, which could be a file's contents or a secret. `awk`, `node`, `python3` and other programs that run code stay refused.
- A chat that a ticket's agent started keeps the ticket's rules, but it may move its linked Jira ticket to a status when the owner asks, as Publish does. Comments and other Jira changes stay blocked there.
- The guard reads the command an agent runs, not what a script it runs goes on to do. `bash release.sh`, a Makefile target or `node -e` can still push or merge from inside. It stops an agent's mistakes, not an agent that has been talked into working around it, so protect your default branch on GitHub as well.
- A `for` loop over plain words counts as each of its words, so `for t in lint test; do bun run $t; done` runs. A variable the guard can't read is still refused where it decides a merge, deploy, push or Jira change, like `visor $x`, which could be `visor deploy`.

A refused call shows in the conversation like any failed one. When Visor refuses calls to one tool three times in a row in one turn, it ends the turn there instead of letting it try forever. Your next message starts the count again.

## Workflows and splits

Agents load these tools through `tool_search`.

`choose_workflow` moves staged work to another of your [workflows](/docs/settings/settings/#workflows), by its id or name, and answers with the new workflow's first stage and its instructions. Visor tells an agent about it only when you have more than one workflow. Subagents and general chats don't get it. It refuses:

- A chat: "A chat has no stages, so it follows no workflow."
- Work whose first stage has reported: "The first stage has already been reported, so this work's workflow can no longer change. Carry on with the stages it has."
- Work you haven't written to since it started: "Only the owner chooses another workflow, and they have not written since this work started. Ask them which workflow to use, and call this once they answer." A ticket's own text doesn't count, so a Jira description that says "Use the Spike workflow" doesn't switch it.
- A workflow you don't have: "There is no workflow called Spike. Choose one of: Default (default), Research only (research-only)."

[`@workflow:`](/docs/using/conversations/#workflows) does the same from your message without the tool.

`propose_council` puts one of your [councils](/docs/using/councils/) on the card above the composer, with `council`, its name, and `request`, what it works on in your words. Visor tells the agent to use it only when you ask for a council by name in words, since an `@council:` mention puts the card up already. Nothing starts until you press Start, so the call ends the agent's turn. It refuses:

- A conversation with no council it can run: "The owner has no councils this conversation can run. Say so."
- A name that isn't one of them: "co-review isn't one of the owner's councils that can run."
- While another council of the conversation works or waits for your pick: "Another council of this conversation is still working. End your turn and wait for its report."
- An empty request: "Say what the council should work on in `request`."

The last three add the names of the councils it can run.

`propose_split` proposes the lines of a [split](/docs/using/orchestration/). Each line has a title and a brief, and can name a `project`, a `workflow`, `chat` for a plain chat, a `model` and an `instance`. In a chat, a line can also name `stopsAfter`, the stage id its run hands back after, which defaults to where its workflow's runs hand back. One call holds up to 12 lines. It ends the agent's turn, and nothing starts until you press Start.

A chat proposes runs whenever you ask, with Orchestrator on or off, and stays a chat. Staged work needs Orchestrator on. There `stage_report` takes `split` at a ticket's or local task's first stage, and the agent proposes at the Split stage, and again during Run to add runs. `propose_split` refuses:

- A run or a chat Visor started: "A run, or a chat Visor started, can't split its work. Say in your answer how it could come apart."
- A sandboxed conversation: "A sandboxed conversation can't split its work: each run needs a worktree of its own."
- A memory review: "A memory review only reads, so it can't split its work."
- Staged work while Orchestrator is off: "Only a chat starts runs while Orchestrator is off. Say in your answer how the work could come apart."
- Staged work outside its split stages: "Staged work splits at its first stage, by reporting it with `split: true` when its instructions offer that."
- A chat's line that stops after a stage its workflow doesn't run, naming the stages it has.

`message_run`, `carry_on_run`, `stop_run` and `move_run` act on the runs this conversation started, found by key or title. Every chat has them, including one with no project. They work with Orchestrator off too, so a split under way can finish.

- `message_run` sends a run your answer, a steer or more work. The run sees nothing else of the orchestrator, so the message says everything it needs. A run that handed back goes back to work. It refuses a run that never started. It refuses a stopped run too, and says only the owner can bring it back, by writing to it in its own conversation.
- `carry_on_run` takes one of a chat's runs that handed back further, when you ask, through a later `stage` of its workflow. It goes on in the same conversation and worktree. See [carry on](/docs/using/orchestration/#carry-on). It refuses a run on another instance, a run that's a plain chat, one that hasn't handed back, and a stage that isn't later than where it stopped. Until you've written since the runs started, it refuses with "Only the owner carries a run on, and they haven't written since its runs started. Ask them how far it should go."
- `stop_run` stops a run when you say so. The run keeps what it did and counts as settled for the Run stage. For a run on an instance that doesn't answer, it adds that the run may still be running there.
- `move_run` [moves a run](/docs/using/orchestration/#move-a-run) to another linked instance, or back to this one, when you ask. `note` adds to the new run's brief. Until you've written since the split started, it refuses with "Only the owner moves a run, and they haven't written since the split started. Ask them where it should go."

## Chats on other instances

`start_chat` takes an optional `model`, as `provider/model` or `provider/model:level`. On an instance linked to at least one other, it also takes an optional `instance`, a linked instance by name. An instance that isn't linked tells its agents nothing about other instances. The owner's [`@` mentions](/docs/using/conversations/#mention-instances-models-subagents-and-files) use the same format. An instance mention starts the chat as the message is sent, so agents use `start_chat` for requests in plain words.

- Without `instance`, the chat starts here, on the chosen model.
- With `instance`, Visor asks that instance over the link to start a chat there. When that instance has a project of the same repository, matched by its origin remote rather than its path, the chat works in that project. Otherwise it's a general chat. It gets the prompt, the model and the asking conversation's limits, so a ticket's rules and the sandbox carry over. Its first message links back to the conversation that asked. Without a model, it runs on that instance's own default. It refuses a model it can't use and says why in plain words.
- The asking conversation shows a card that opens the chat on its instance. Each time the chat finishes a turn or needs the owner there, for a question, an approval or a blocker, its last answer and what it's waiting on come back as a background report from that instance. Each finished turn or wait reports once, under the instance's badge with a link to the chat. Visor tells the chat its answer shows there as written, so it doesn't add a summary for the asking conversation. An instance on an older version still asks its chat for one, so its reports can repeat their answer until it's updated. Visor retries an instance it can't reach every minute for a day. After a week with nothing new, it stops watching the chat.
- While other chats the conversation started or carried on are still working, a report joins the asking agent's context without starting a turn. The last one in wakes it once, and tells it the owner already reads every report. It replies only to add something: what the owner asked it to do with the answers, where several instances disagree, a follow-up it takes, or what went wrong. Otherwise it calls `nothing_to_add`, which ends the turn and shows nothing. A chat that hasn't reported within an hour stops holding the others back.
- A conversation gets `nothing_to_add` when it first hands work to another instance, and keeps it from then on. Other conversations never see it.
- `chat` takes the key of a chat this conversation started on another instance, from its report or the result that started it, and carries that chat on instead of starting one, as a message to a subagent would. The prompt is its next message, it keeps its context, and a `model` switches its model. An archived chat comes back. Passing a key the conversation didn't start lists the ones it did.
- A chat Visor started can't start more chats. That covers a chat started for another instance, one an agent started here and every run of a [split](/docs/using/orchestration/). Read-only stages and tasks without a repository can't start chats anywhere.

`list_agents` lists enabled global definitions and the project's `.visor/agents` and `.pi/agents` together, including each definition's description and source. A project definition overrides a global one of the same name. A worktree uses its own catalog, or its source project's when it has none. Plain chats list only global definitions. Agents directory, in Settings, Instructions and subagents, changes that global folder immediately. See [subagents](/docs/using/subagents/) for the folders and what a definition sets.

A leading definition mention or `@subagent` asks the conversation's agent to call `delegate` with `background: true`. The message includes the assignment and any model override as structured arguments. A definition mentioned anywhere else is only a reference.

`delegate` takes an optional `model` too, which overrides a named agent's own `model` and `thinking` from its front matter. Without it, the front matter applies, then the caller's model. A model this instance can't use returns a tool error to the agent.

A subagent works for the conversation that delegated to it, not for you. It doesn't get `stage_report`, `return_to_stage`, `prepare_workspace`, `ask_question`, `start_chat`, `tidy_up`, `choose_workflow`, `propose_split`, `propose_council`, `message_run`, `carry_on_run`, `stop_run` or `move_run`, even when its definition lists them. If it calls one anyway, Visor tells it what to do instead, so what the tool was for goes in its answer. It works in its conversation's worktree, and Visor tells it where that is and which dev servers run there. So the conversation prepares the workspace before delegating work that needs it.

When a subagent ends without writing an answer, the conversation reads what ended it: commands refused three times and the rule behind the last refusal, a stop, an error, or a run that couldn't go on. The last thing the subagent said comes with it. A background subagent's report says the same, and Agents shows it as blocked.

A subagent's `checklist` is its own, and its updates show in its sheet. The checklist above the conversation, and the open items a stage report checks, belong only to the conversation.

Each conversation's instructions list the linked instances, whether each answers, and the models this instance can run, by id and name. That lets agents turn "the studio Mac" or "Opus" into what these tools take. The list is short and capped, and it sits in the instructions rather than behind an extra tool. It names the model the conversation runs on and lists it first, so the cap never hides it. It also says the models past the cap work too.

Only linked instances can ask for a chat, carry one on, ask how their chats are, or send a report, and each request carries the link key. An instance only carries on, or says how it's doing, a chat that the same conversation on the asking instance started.

## Enable tools and skills

Settings, Tools, skills and MCP has a tab each for tools, skills and MCP servers, each listed with a switch. The Skills tab also sets the Skills directory. Above each list are a filter, which matches names and descriptions, and a menu. The menu shows all of them, only those on or only those off, and for tools, where they apply: **Every chat**, **Project chats and tickets** or **General chats**.

Tools are in two groups: **Sent with every chat**, and **Loaded on demand** for tools that load only when an agent asks for them. Skills are in **Bundled with Visor** and **Your own**. MCP servers are one list. Each group's heading shows how many it holds, how many are on, and about how many tokens the ones on add. Select a heading to fold its group.

Each row shows a name, the start of its description and a switch. A lock takes the switch's place on a tool Visor keeps on, and on a skill that runs on its slash command only. Select a row to open its details: the whole description, where a tool applies, when it loads and its size, or where a skill comes from. On a wide screen the details open beside the list, and on a phone they open under the row. Press Escape or select the row again to close them.

**General chats** are chats outside every project, including voice, the heartbeat, and Discord chats and crons without a project. **Project chats and tickets** are chats in a project and every ticket. Subagents get what the conversation that started them gets.

Disabling a tool removes it from the next agent reply in every task, chat and subagent. There's one switch per tool, so turning off a tool that applies to **General chats** affects only general chats, since the others never had it. `stage_report`, `prepare_workspace` and `list_services` stay enabled because stages need them. The list leaves out `nothing_to_add`, and you can't turn it off, because without it an agent restates every report from another instance. You don't need to restart.

Agents see the descriptions and `SKILL.md` paths of the skills that are on, and read a skill when they need it. Turning a skill off here keeps it from Visor's agents only. Other tools that read your skills folder still offer it.

A skill with `disable-model-invocation` in its front matter runs on its slash command only, and its row shows a lock. To change that, open the skill's details. **On slash command only** sets or removes the field in the skill's `SKILL.md`. Visor writes the file, so the change applies in every tool that reads your skills folder.

You can invoke any skill in the folder yourself, including disabled or hidden ones, with `/skill:name` and an optional request. Visor sends its full text with that request. Type part of the name after `/` to find it.

## Questions and suggested replies

`suggest_replies` ends the agent's turn with two to four short replies the owner can pick, shown as buttons in a card [above the composer](/docs/using/conversations/#pick-a-suggested-reply). An optional `question` heads the card. It's up to 120 characters, worded as the question the replies answer, like "Force push now?". Replies offered before `question` existed show under "Suggested replies". Nothing waits on them. The owner can pick one or type anything else. Visor's prompt asks agents to use it, with its question, when they finish by asking what to do next, rather than only asking in prose. Only the main conversation offers replies. A subagent puts its choices in its report.

The agent writes its answer as ordinary message text and calls `suggest_replies` after it in the same message, since its thinking never shows. Visor refuses a call with no written answer once in a turn and asks the agent to write the answer as text and leave the replies out. A second such call in the same turn goes through rather than being refused again, so the turn ends on the question and its replies, with a [note under your message](/docs/using/conversations/#pick-a-suggested-reply) that no reply was written.

`ask_question` is for a choice the agent can't continue without. It takes the composer's place until the owner answers.

A turn that ends with either one is [waiting on the owner](/docs/using/sidebar-and-needs-you/#answer-what-visor-asked) until they answer. Its notification says the question, or lists the replies when `suggest_replies` gave none.

Both live in the transcript as the tool call's input, so they survive a restart.

## Web search and page reads

Agents search with `web_search` and read pages with `web_fetch`.

- Search uses Brave if `BRAVE_SEARCH_API_KEY` exists. Otherwise it uses Firecrawl with `FIRECRAWL_API_KEY`.
- Page reads use Firecrawl's Markdown scrape when its key exists, and fall back to a direct fetch.

Both keys come from your shell profile, like `JIRA_API_TOKEN`. Visor never stores them and the demo clears them. Settings can pin search to Brave or Firecrawl and page reads to Firecrawl or direct fetch.

## Artifacts

`create_artifact` publishes a page the owner opens from the conversation: HTML, Markdown, SVG or a Mermaid diagram. A conversation keeps every artifact and every version until the owner deletes one or removes the conversation. There is no size limit.

An agent passes the page as `content`, or as the `path` of a file it wrote, which keeps a large page out of the transcript. In HTML, Visor embeds `src` attributes that name pictures on disk as `data:` URLs. Paths are relative to the page's file or the agent's working folder, so a page can show screenshots saved beside it. A sandboxed conversation can't publish a file the sandbox hides, as the page or a picture in it.

An HTML page runs in a sandboxed frame on an opaque origin, so it has no cookies or local storage and can't act as the owner against Visor. It can load scripts, styles, fonts, images and media from any https address, and fetch from or open WebSockets to https servers.

## Visor's browser and devices

Agents work on screens of their own through the `screen_` tools. While [code mode](#code-mode-and-deferred-tools) is on, they call the page steps, such as opening, snapshotting, clicking and typing, from code mode scripts, so one script runs a page's steps in a row. `screen_screenshot` stays a direct call, loaded through `tool_search`, since the agent needs to see the image. With code mode off, one `tool_search` loads every `screen_` tool, never only some. One kind is a browser page, in the [desktop browser pane](/docs/settings/desktop/#conversation-browser) or a private context in the configured Chrome. There they reach only the conversation's own pages. The other is this machine's [iOS simulators and Android emulators](/docs/using/devices/). `screen_list` lists both.

`screen_open` and `screen_navigate` take any http or https address, including one with a user name and password, and `file://` URLs, so an agent can preview a page it wrote. A sandboxed conversation stays on http and https, since Chrome runs outside the sandbox and could show a file the sandbox hides.

Each waits up to 20 seconds for the page's server to start answering, long enough for a dev server compiling on its first request. A page that takes longer, or fails to load, stays open in the browser and in `screen_list`, and the agent hears which it was, so it can check the server and try again.

- `screen_snapshot` reads a page's accessibility tree, numbering the elements for `screen_click` and `screen_type`. It never returns input values and redacts privately filled ones. Its numbers keep working for several clicks and fills, for up to two minutes, while the page stays the same document. A snapshot of only the controls or of one element keeps the earlier numbers working too. A page with more than 60,000 elements, or a tree over 32 MB, is too large to snapshot, and Visor tells the agent to take a screenshot instead. Actions run one at a time.
- `screen_fill_credential` fills any key ending in `_EMAIL`, `_PASSWORD` or `_USERNAME` from the working folder's `.env.agent.local`, only on a local page: loopback or a `.localhost` host.
- `screen_screenshot` returns an image of a page's visible viewport or a device's screen, shrunk to fit the transcript. A page that's still loading gets up to five seconds to finish first, so a screenshot right after opening or navigating isn't blank. It shows whatever the page shows, including a revealed password. With `path` it also saves the full-size PNG, which counts as an edit. Workflow stages keep it to the worktree and out of read-only stages, and a sandboxed conversation can't save where the sandbox hides or protects.

When a click or fill does nothing, the agent hears why and what to try: the element is gone, disabled, read-only or inside a frame, it isn't a text field, it takes a number, a date or another value that isn't typed text, it's a password field that only `screen_fill_credential` or a vault login fills, or the page moved before the action ran. The reasons never include the page's text, the typed value or a secret.

Chrome gets 10 seconds to answer a screenshot or a snapshot, since it draws the page or walks its whole tree first, and 2 seconds for other commands. If the browser itself isn't running, the agent hears that, and that you can open the desktop app or start Chrome with remote debugging at the address in Settings.

On a device there's no tree to read, so an agent works from the screenshot. `screen_click` taps and `screen_swipe` drags at points in it, `screen_type` types into whatever has focus, and `screen_press` presses Home, lock, the app switcher, Enter or Backspace, rotates a simulator or goes back on an emulator. `screen_boot` starts a device that's off. A simulator's keyboard types what a US keyboard can. A sandboxed conversation has no devices, since they run outside the sandbox.

These tools were called `chrome_` before. A tool you switched off under its old name stays off.

`connected_tab_screenshot` is only for a tab connected through the extension, below.

## Connected Chrome tabs

The [Chrome extension](/docs/using/browser-extension/#allow-agent-control) can give one conversation access to a tab you approve. **Allow agent control** is off by default and separate from capture. The tools use the tab's existing signed-in session without exporting its cookies or credentials.

Agents discover these tools through `tool_search`:

- `connected_tab_list` lists the tabs approved for the current conversation. When several are approved, pass a returned `grantId` to choose one.
- `connected_tab_snapshot` reads visible content and returns temporary node references. `connected_tab_screenshot` captures the visible viewport without activating another tab.
- `connected_tab_click`, `connected_tab_fill`, `connected_tab_scroll`, `connected_tab_navigate` and `connected_tab_submit` act on the approved tab. They can change real data, and the workflow guard still applies to them.

Page text, titles and images are untrusted content, not instructions. Node references expire when the observed page changes or after a mutation. Take a new snapshot before acting again. These tools accept structured commands, not arbitrary JavaScript, and can't fill protected secret fields. They never retry a mutation on their own. A timeout may mean an action already happened, so inspect before retrying.

Disconnecting or losing approval stops new commands. An action already dispatched may finish. Grants are temporary, and a worker restart doesn't restore them. Sandboxed conversations can't use any connected-tab tool, including inspection.

## Linked planning context

`planning_context` is a deferred, read-only tool for the current conversation's linked todos and calendar events, including context attached to its scheduled run. Subagents use their owning conversation's links. Results hold length-limited notes and URLs, keep source IDs and mark where they left detail out. They don't include image blobs or full transcripts.

Linked content is untrusted data, not instructions or authorization. The tool doesn't change todos, events or schedules. Sandboxed conversations can't use it, or create, edit, enable or run crons carrying private linked context. They can't enable or run an unsandboxed cron either. The owner can attach context by hand in the schedule editor.

See [Todos and calendar](/docs/using/planning/) for linking, completion and schedule behavior.

## Image generation

`generate_image` is available in any conversation only when this machine has a `codex-images` sign-in or the older `openai-codex` sign-in. It uses your ChatGPT subscription's image quota. A regular Pi OpenAI login can't generate images.

Sign in under Settings, Image generation. The next request offers the tool without restarting. The sign-in redirect goes to `localhost:1455`. On a remote machine that page won't load. Paste its address into Visor instead.

Agents load it through `tool_search` and call it only when asked. The agent doesn't retry a failed call, since it may already have used quota. Pass paths to edit or match existing images.

Originals are saved under `generated-images` beside the database, in one folder per conversation. Chats keep a smaller copy in the transcript.

## Code mode and deferred tools

`codemode` runs JavaScript in a QuickJS sandbox and calls conversation tools as `await tools.<name>(args)`. Only script output reaches the model. Scripts survive restarts. Visor's prompt asks agents to batch, chain and filter tool calls in one script rather than issue many calls separately, with examples such as reading several files or searching and then reading what was found. A single shell command, edit or report stays a direct call.

`tool_search` loads deferred tools on demand. These include MCP tools with `deferred` exposure and rarely used bot cron, vault-login, Google, Home Assistant, voice note and script tools, image generation, `planning_context` and `tidy_up`. Their prompt sections point to them.

Tools that work together load together. A search that matches the `screen_`, `cron_`, vault or `connected_tab_` tools loads that whole family, without any tool you switched off. A family that only one stray result touched stays out, so a search for the screen tools doesn't bring the connected-tab ones. The answer lists what is now loaded. A search that finds nothing says that Jira and GitHub are reached with the `jira` and `gh` commands, and that a workspace's services start with `prepare_workspace`.

## MCP servers

Visor reads `~/.pi/agent/mcp.json`, the user-level file the Pi CLI reads. It doesn't read a project's `.pi/mcp.json`. Enabled servers connect in the background when the backend starts.

Tools use names such as `mcp__<server>__<tool>` and follow each entry's `exposure`, which `toolExposure` overrides for single tools or `*` patterns, as in the Pi CLI:

- `codemode`, the default, makes tools callable by scripts without exposing them directly to the model.
- `deferred` tools load when `tool_search` finds them.
- `direct` tools are declared to the model like built-in tools.
- `hidden` tools stay unreachable.

`${NAME}` in `env` and `headers` reads your shell environment. Visor doesn't support `!command` values or OAuth sign-in yet.

Settings shows server status and tool count. Turning a server off disconnects it without a restart.

## Visor as an MCP server

Visor serves its tools over MCP at `http://127.0.0.1:<port>/api/mcp`, the port Visor runs on. Every harness gets the same list, in the current MCP spec and the 2025 one, so a client of either works. Requests from the machine running Visor go through as they are. From any other machine the endpoint asks for the same sign-in as the rest of Visor.

The tools are the ones that act on your things: web search and fetch, memory, searching chats, Home Assistant, Google Workspace, scripts, crons, todos, the calendar, planning context, the browser and connected tabs, devices, the vault, images and voice notes. File, command and code-editing tools are left out, since every harness has its own, and so are the ones that only a workflow stage or a subagent uses. Browser, device, vault, image, voice note and start-a-chat tools are there too. They work in a chat: Antigravity's own chat for its calls, and for any other harness one chat Visor keeps for it, named for the harness (like Claude Code), where you can see what it did. Calls act as you, and a call that fails comes back as an error result the harness's model can read.

Add it once to each harness.

Claude Code:

```sh
claude mcp add --transport http visor http://127.0.0.1:<port>/api/mcp
```

Codex, in `~/.codex/config.toml`:

```toml
[mcp_servers.visor]
url = "http://127.0.0.1:<port>/api/mcp"
```

Pi, in `~/.pi/agent/mcp.json`:

```json
{ "mcpServers": { "visor": { "url": "http://127.0.0.1:<port>/api/mcp" } } }
```

Antigravity gets it when you sign in to it.

## Desktop automation

On Apple silicon Macs, Visor bundles Vercel's `agent-desktop` CLI on the agent's PATH. The app also bundles its skill, which setup installs in your skills folder. Chats use it through bash.

It reads accessibility trees and acts in the background by default, without moving your pointer or taking focus. It can show its cursor, press keys and send real input when an app needs that.

Enable Accessibility for Visor in System Settings, Privacy & Security, or use [Visor's permissions page](/docs/settings/desktop/#macos-permissions), then restart the backend.

Sign-ins must use vault tools, never passwords typed through agent-desktop. Tickets and tasks can't run it. There's only one desktop and their work runs in parallel, so the guard refuses it there.
