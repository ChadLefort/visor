---
title: Agent tools and sandboxing
description: What agents can use in Visor, how the sandbox and workflow guard limit them, and how to turn tools on and off.
---

## Sandbox

Ordinary conversations run without a sandbox, like the Pi CLI. A chat works in its project, its worktree, or a directory you pick. Only you choose that directory, and Visor blocks your home directory, system directories, and hidden directories like `~/.ssh`. See [starting a chat where it works](/docs/using/conversations/#start-a-chat-where-it-works).

To keep a steered agent away from your files and logins, run its chat or cron [in a VM](/docs/using/vms/). Prompt injection in mail, web pages, feeds or issue comments can try to steer an agent, and one in a VM reaches only what the VM holds. Leave crons that must act as you on your computer, such as ones that publish packages, SSH to servers or update macOS. A VM has only [the logins you give devvm](/docs/using/vms/#what-a-vm-doesnt-protect).

### Sandboxed chats

Memory reviews run sandboxed on your computer, because they read chats that may hold untrusted text. Their file tools read only the memory directory and the project being reviewed. They write nothing and run no commands. Visor resolves links before it checks a path, so a link that points elsewhere is refused too.

Any other sandboxed chat, such as one a sandboxed cron started before crons moved into VMs, can't use files or run commands. Chats that a sandboxed chat starts are sandboxed too.

Sandboxed chats also lose tools that act on your computer. They can't write memory, prepare workspaces or services, control devices or tabs connected from Chrome, reach your [Home Assistant](/docs/connect/home-assistant/) home, open `file://` pages, or use Google Drive, attachments, or file operations in Google Workspace. With the `cron` tool they can only list crons and turn them off, because a cron reaches more than they can. [Antigravity models](/docs/connect/models/) are refused, because their own file and shell tools run outside the sandbox.

No chat, sandboxed or not, can change Antigravity's runtime or sign-in under `~/.local/opt/agy-acp`, `~/.local/bin/agy_acp_server.par`, and `~/.gemini/antigravity-acp`.

## Workflow guard

Staged work never merges, deploys, or pushes the default branch, and Research and Branch stages are read-only.

- **Write stages and chats.** `psql` runs any query, `docker` runs any subcommand, and `curl` accepts any method, flag, output, or variable, except GitHub API requests that deploy or merge.
- **Read-only stages.** Commands may redirect output to the temp directory, run read-only `psql -c` queries, run `docker ps`, and run `curl` without sending payloads or writing files. Quoted variables in such URLs, like `curl -s "http://localhost:$PORT/health"`, are allowed.
- **Read-only shell allowlist.** Every command in the pipeline must be known read-only:
  - Git read commands and plumbing (`git merge-base`, `git ls-tree`, `git rev-list`, `git cat-file`, `git show-ref`, single-arg `git symbolic-ref`, `git config --get`, `git tag --list`, `git stash list`, `git stash show`, `git worktree list`).
  - Standard text and file utilities (`test`, `[`, `nl`, `readlink`, `realpath`, `printf` without `-v`, `du`, `date` without setting the clock, `column`, `tac`, `comm`, `shasum`).
  - `env` or `xargs` wrapping any of them.
- **Variables and expansions in read-only stages.** `$(...)`, backticks, and plain-word variables like `base=main; git diff "$base"...HEAD` are allowed when inner commands are read-only. All-caps environment variables like `PATH`, `HOME`, or `GIT_DIR` are refused unless they only set colors, time zone, locale, database connection, or `cat` as pager. Arithmetic, subscripts, `test -v`, and dynamic arguments to tools whose flags can write, like `git log "$x"`, are refused.
- **Refusals.** A refusal names the first non-read-only program, subcommand, and flag, such as `bun install`, never other arguments that might contain secrets. Code runners like `awk`, `node`, and `python3` stay blocked in read-only stages.
- **Ticket-spawned chats.** A chat started by a ticket's agent keeps the ticket's guard rules, except it may move the linked Jira ticket when you ask, like Publish does. For comments and other Jira changes it asks you first.
- **Loops and dynamic commands.** A `for` loop over plain words checks each word, so `for t in lint test; do bun run $t; done` works. Dynamic commands where an unknown variable could merge, deploy, push, or change Jira, like `visor $x` becoming `visor deploy`, are refused.
- **Scope.** The guard inspects the command itself, not what scripts like `bash release.sh`, Makefile targets, or `node -e` do internally. Protect your default branch on GitHub too. Pushing tags and creating GitHub releases aren't blocked either, so if a project deploys from its tags, protect those on GitHub as well.

Refused calls appear like normal failed tool calls. Three consecutive refusals on the same tool in one turn end the turn until your next message.

## Workflows and splits

Agents load these tools on demand via `tool_search`.

- **`choose_workflow`.** Switches staged work to another of your [workflows](/docs/settings/settings/#workflows) by ID or name and returns its first stage instructions. Shown only when you have multiple workflows, and unavailable to subagents and general chats. Refuses plain chats, work whose first stage already reported, unknown workflow names, or work where you have not sent a message since it started, so ticket text alone cannot trigger a switch. You can also switch directly with [`@workflow:`](/docs/using/conversations/#workflows).
- **`council`.** Proposes, starts, follows, and stops your [councils](/docs/using/councils/), and applies what you pick. It is one tool whose `action` picks what it does:
  - `propose` displays a council in a card above the composer with `council` and `request`, then ends the turn until you press Start. Used when you name a council in plain words but want to look at it first. Refuses if no runnable councils exist, the name is invalid, `request` is empty, or another council is already active in the conversation.
  - `start` starts a council at once when you ask in words to run or retry it, with the same checks as the card's **Start**. A card already up for that council starts as you left it. Refuses until you have written since the work or its last council started, for councils from the project's own files, while another council's stage card holds the stage, and for everything `propose` refuses.
  - `status` lists your councils, and reports the latest one's phase and each member's model, state, and error.
  - `stop` stops the working council like **Stop council** on its panel, or only one `member` such as `Worker 2`, whose reviewers hear it stopped.
  - `apply` lands your `pick` from a finished council that makes changes, `plan`, a worker such as `Worker 2`, or `none`, the same as [**Apply**](/docs/using/councils/#compare-and-apply) under its report. Refuses until you have written since the council finished or its last pick.
- **`run`.** Starts and steers [runs](/docs/using/orchestration/), and runs commands on linked instances and in VMs. `action` picks what it does:
  - `start` proposes up to 12 `parts`, each with a title, brief, and optional `project`, `workflow`, `chat` for a plain chat, `model`, `instance`, and in chats `stopsAfter`. It ends the turn until you press Start. Chats can propose runs anytime regardless of the Orchestrator switch; staged work requires Orchestrator on and splits by finishing the first stage with `stage` and `split: true`, then proposes in Split and Run. Refuses runs, Visor-started chats, sandboxed chats, memory reviews, staged work when Orchestrator is off or outside split stages, and invalid `stopsAfter` stages.
  - `message` sends a reply, steer, or extra work to `run`, a run this conversation started, found by key or title. Runs see nothing else from the orchestrator, so the message must be self-contained. Resumes handed-back runs and refuses unstarted or stopped runs; only you can resume a stopped run in its own conversation.
  - `continue` advances a handed-back chat run through a later `stage` in the same conversation and worktree. See [carry on](/docs/using/orchestration/#carry-on). Refuses remote runs, plain-chat runs, runs that have not handed back, non-later stages, or calls before you have sent a message since the runs started.
  - `stop` stops an active run on request. The run keeps its work and counts as settled for the Run stage. Warns if a remote instance is unreachable.
  - `move` [moves a run](/docs/using/orchestration/#move-a-run) to a linked `instance` or a VM, or back here without one, with an optional `note` added to the new brief. Refuses until you have sent a message since the split started.
  - `exec` [runs a shell command on another instance](/docs/using/orchestration/#run-a-command-on-another-instance) or in a VM against the conversation's current work, uncommitted changes included, without starting a run. The conversation needs a repository. Without one, `hand_off` can start a chat there instead. It needs no approval from you, and the exit code and the end of the output come back as a report.

All chats have `run`, even without a project or with Orchestrator off. `move`, `exec` and a part's `instance` are there only while this instance is linked to others or has a VM. Chats [in a VM](/docs/using/vms/) have them only if you [let VMs use your instances](/docs/settings/instances/#let-vms-use-your-instances).

## Chats on other instances

`hand_off` with `action: chat` starts a new chat with an optional `model`, written as `provider/model` or `provider/model:level`, and on linked instances an optional `instance` name. Agents use it for plain-text requests; [`@` mentions](/docs/using/conversations/#mention-instances-models-subagents-and-files) start remote chats immediately on send.

- **Local vs. remote.** Without `instance`, the chat starts where the asking conversation runs: on this computer, or in the same [VM](/docs/using/vms/). With `instance`, Visor sends the request over the instance link and matches the project by Git origin remote, falling back to a general chat. The remote chat inherits the asking conversation's limits and sandbox, links back, and uses the target's default model if none is specified. `instance` also takes a [VM](/docs/using/vms/#start-a-chat-in-a-vm-from-another-chat), here or on a linked instance, whose chat works on that VM's project.
- **Reports and completion.** A card links to the remote chat. Every completed turn or wait for a question, approval, or blocker reports back once as written, under the instance badge. Visor retries an unreachable instance every minute until the report gets through or that instance refuses it.
- **Coordinating multiple remote chats.** While other remote chats are still active, incoming reports enter context without triggering a turn. The last report wakes the agent once, with a one-hour timeout per chat so stragglers do not block forever. The agent replies only if it has something to add; otherwise it calls `nothing_to_add`, available once a conversation hands work to another instance, to stay silent.
- **Continuing a remote chat.** Pass `chat` with the key of a chat this conversation started to send a follow-up message instead of starting a new chat. It keeps context, unarchives archived chats, and accepts a new `model`.
- **Restrictions.** Chats started by Visor, including remote chats, agent-started chats, and [split](/docs/using/orchestration/) runs, cannot start further chats. Read-only stages and tasks without a repository cannot start chats. Only authenticated linked instances can start, continue, or report on chats they own.

Subagent discovery and delegation:

- **Agents to hand off to.** Each conversation that has `hand_off` sees the enabled global definitions plus the project's `.visor/agents` and `.pi/agents` in its instructions, so it needs no call to find them. Project definitions override global ones, worktrees fall back to their source project, and plain chats see global definitions only. Each listing shows the first 300 characters of a description. Changing **Agents directory** in Settings, Instructions and subagents applies from the next reply. See [subagents](/docs/using/subagents/).
- **`hand_off`.** `action: subagent` starts a background subagent inside the conversation that reports back. Pass `background: false` to wait for its answer, or `resume` with an existing subagent id to continue or steer it. `action: chat` starts a chat of its own that shows under Chats. Leading `@<AgentName>` or `@subagent` mentions instruct the agent to call `hand_off` with `action: subagent`. An optional `model` overrides the definition's `model` and `thinking` front matter, which otherwise override the caller's model. An optional `todo` names the checklist item the subagent takes on, and the checklist then shows that subagent on the item.
- **Subagent limits.** Subagents report to the parent conversation, not to you. They never receive `stage`, `prepare_workspace`, `ask`, `tidy_up`, `choose_project`, `choose_workflow`, `council`, or `run`, and `hand_off` refuses them a chat. They share the parent's worktree and dev servers, and keep their own `checklist` separate from the conversation's. If a subagent exits without writing an answer due to three refusals, a stop, or an error, the parent receives the reason and last output, and Agents marks it blocked.

Each conversation's instructions include a short, capped list of linked instances. For each one it says whether it's reachable, whether it has or can clone the conversation's repository, and whether it's busy with runs or commands. The instructions also list the available models, the current one first. Agents use that list to resolve names like "the studio Mac" or "Opus" without extra tool calls.

## Enable tools and skills

Open **Settings, Tools, skills and MCP** to toggle tools, skills, and MCP servers without restarting. The Skills tab also sets the Skills directory. In the Mac app the tabs are **Web**, **Tools**, **Skills**, **Servers** and **Clients**, with a search field on the middle three. In the web app they are **Tools**, **Skills** and **MCP**, each with a text filter and a menu to show what's on or off. The Tools menu also filters by **Every chat**, **Project chats and tickets**, or **General chats**.

- **Groups.** Tools split into **Sent with every chat** and **Loaded on demand**. Skills split into **Bundled with Visor** and **Your own**. In the web app each group header shows its count, enabled count, and estimated token cost. The Mac app shows the token cost under each group of tools. Select a row to read its full description and how it loads.
- **Chat scopes.** **General chats** are chats outside projects, including voice, the heartbeat, and projectless Discord chats and crons. **Project chats and tickets** cover project chats and all tickets. Subagents inherit their parent's enabled tools.
- **Locked tools.** `stage` and `prepare_workspace` stay locked on for stages, and core routing and orchestration tools (`tool_search`, `choose_project`, `choose_workflow`, `council`, and `run`) are also locked on. `nothing_to_add` is hidden and always enabled so agents do not echo remote reports. Disabling any other tool takes effect on the next agent reply. A name Visor no longer has, in Settings or an agent's `disallowed_tools`, turns nothing off, and older conversations show calls to such tools as plain tool calls.
- **Skills.** Agents see enabled skills' descriptions and `SKILL.md` paths and read them as needed. Disabling a skill here affects Visor only. Skills with `disable-model-invocation` in front matter run only via slash command. To change that, use **Slash only** on the skill's row in the Mac app, or **On slash command only** in its details in the web app. Both edit `SKILL.md` directly. You can run any skill manually, even disabled ones, with `/skill:name`.

## Questions and suggested replies

`ask` ends a turn by asking you something, and its `waiting` flag says whether the run waits for your answer. With `waiting: false` it shows 1 to 4 short reply buttons in a card [above the composer](/docs/using/conversations/#pick-a-suggested-reply), with an optional `question` heading up to 120 characters. Nothing blocks on it; you can pick a button or type your own reply. Only main conversations use it; subagents put choices in their report.

Agents must write their response as normal message text before offering replies in the same turn. When a call comes without text, Visor keeps its buttons and asks the agent to write its answer, then shows them under that answer once the turn ends. A second text-free call in the same turn ends it on the buttons with a [note under your message](/docs/using/conversations/#pick-a-suggested-reply).

A waiting `ask`, the default, is for blocking choices the agent cannot proceed without and temporarily replaces the composer. With a `command`, it asks permission for one Jira change, written in plain words such as "Assign TEST-412 to me". The prompt shows it with **Allow** and **Decline**, and Visor makes the change once only if you allow it. Turns ending in either kind of `ask` count as [waiting on the owner](/docs/using/sidebar-and-needs-you/#answer-what-visor-asked), send a notification with the question or options, and persist in the transcript across restarts.

## Web search and page reads

Agents search with `web_search` and read pages with `web_fetch`.

- `web_search` uses Brave when `BRAVE_SEARCH_API_KEY` is set, otherwise Firecrawl with `FIRECRAWL_API_KEY`.
- `web_fetch` uses Firecrawl's Markdown scrape when `FIRECRAWL_API_KEY` is set, falling back to direct fetch.
- `web_fetch` reads only public pages. It refuses this computer, your local network and other private ranges, Tailscale's `100.64.0.0/10` included. That goes for an address and for a name that resolves to one. It follows a redirect only to another public page. For a local dev server, agents use [Visor's browser](#visors-browser-and-devices) or a shell command such as `curl` instead.

Both keys are read from your shell profile, never stored by Visor, and cleared in demo mode.

To switch providers, for example when one runs out of credits, pick **Web search** or **Reading web pages**. They're in **Settings, Tools, skills and MCP**, on the **Web** tab in the Mac app and the **Tools** tab in the web app. In the iPhone app they're in **Settings, Web search**. **Automatic**, the default, follows the order above: search tries Brave, then Firecrawl, and page reads try Firecrawl, then read the page directly. A pinned provider is used alone: if its key is missing, the tool fails instead of falling back. Both show whether Visor found each key.

## Artifacts

`create_artifact` publishes an HTML, Markdown, SVG, or Mermaid page inside the conversation, with no size limit and full version history until you delete the artifact or conversation.

Agents pass `content` inline or a file `path` to keep large pages out of the transcript. In HTML artifacts, local `src` image paths relative to the HTML file or working directory are embedded as `data:` URLs. Sandboxed conversations can publish only pages and images their file tools can read.

HTML artifacts render in a sandboxed iframe with an opaque origin, so they have no cookies, localStorage, or access to Visor, while still allowing HTTPS scripts, styles, fonts, media, `fetch`, and WebSockets. Mermaid diagrams take the colors of your theme.

### Inline artifacts

With `inline`, an artifact shows in the chat itself instead of as a card. It works for HTML, SVG and Mermaid, and scripts run, so a chart can have a slider. Agents use it for something small to look at while you read, or when you ask to see something right in the chat. The web app, the Mac app and the iPhone app all show it, and the terminal shows the usual card.

- **Size.** The page is as wide as the chat and as tall as its content, up to 640 pixels. A diagram or image scales down to fit. **See the rest** opens a page that is taller or wider than that full screen, and **Open** does the same for any other.
- **Versions.** Each version stays in the chat where the agent made it. The last few pages you scroll away from keep running, and older ones start again when you come back to them. In the web app, a page that froze the chat as it started waits for **Try again** the next time. One that froze it later runs once more, and waits if it does it again.
- **Network.** An inline page runs without you opening it, so it loads only scripts, styles and fonts from `cdnjs.cloudflare.com`, and other requests are blocked. Visor also turns off WebRTC for it, which no browser can block completely. Opened full screen, it can load whatever other artifacts can.

## Visor's browser and devices

Agents interact with dedicated browser pages and local mobile devices through the `screen` tool, whose `action` picks what it does. With [code mode](#code-mode-and-deferred-tools) enabled, the tool is loaded from the start, so one script can take a page through many steps, read all of it and show a screenshot. With code mode off, staged runs still load it from the start; other chats load it with one `tool_search`.

`list` lists both browser pages in the [desktop browser pane](/docs/settings/desktop/#conversation-browser) or a private context in configured Chrome, and local [iOS simulators and Android emulators](/docs/using/devices/).

- **`open` and `navigate`.** Accept `http://`, `https://` including basic auth, and `file://` URLs. Sandboxed chats allow HTTP and HTTPS only. Both wait up to 20 seconds for the server to respond; slow or failed pages stay open in `list` so the agent can inspect and retry.
- **`snapshot`.** Reads the page as text, with open dialogs first and each table row on one line. Buttons, links and fields get a number, which works until the page loads another document. It never shows what a field holds or a credential Visor filled in. `find` returns only the lines with a given text, `within` reads one element, `changes` shows what's different since the last snapshot, and `waitFor` first waits up to 10 seconds for a text or element. A reply holds about 16,000 characters and says what it left out, while a code mode script gets the whole page. Pages over 60,000 elements or 32 MB need a screenshot instead.
- **`click`, `type`, `choose`, `press` and `hover`.** Use the page with a real mouse and keyboard, so menus, editors and date fields react as they do for you. `choose` picks from a dropdown, and `press` sends keys like `Enter` or `Meta+K`. They take an element's number or its name as a snapshot writes it, like `button "Save"` or `button "Edit" in row "Ada"`, and wait up to 10 seconds for one that is missing, disabled, moving or covered. When several elements match, nothing happens and the agent gets the list to pick from. Otherwise the answer says what changed on the page, and names any page the step opened. Without a `screen`, they use the page the chat opened or used last.
- **Questions from a page.** When a page asks to confirm something, like a deletion, Visor answers no and tells the agent what it asked. The agent has to repeat the step with `accept` to agree.
- **`fill_credential`.** Fills keys ending in `_EMAIL`, `_PASSWORD`, or `_USERNAME` from `.env.agent.local` in the working directory, restricted to loopback or `.localhost` pages.
- **`screenshot`.** Shows the visible part of a page at the size it has on screen, one element of it with `node`, or a device's screen. `detail` keeps every pixel of a sharp display, for small type. It waits up to 5 seconds for a page that is still loading. Passing `path` also saves a full-size PNG, which counts as a file edit restricted to the worktree outside read-only stages. A sandboxed chat can't save one. The workflow guard treats any `screen` call with a `path` this way.
- **Devices.** Simulators and emulators have no accessibility tree, so agents work from screenshots with `click`, `swipe`, `type`, `press` and `boot`. On simulators, `type` takes US keyboard characters. `press` does Home, lock, app switcher, Enter, Backspace, rotate and Android back. Sandboxed chats cannot access devices.

A step that can't be done says why without revealing secrets, such as an element that is missing, disabled, read-only, covered or inside a frame, or a password field. Keys never type into a password field, never copy or paste, and stop if the page moves to another address partway. A page's own Copy button still changes your clipboard when an agent clicks it. The tool can't act inside frames or pick files yet. A button that opens a file picker is reported, so the agent can ask you. The `connected_tab` tool's `screenshot` is separate and only for extension-connected tabs.

## Connected Chrome tabs

The [Chrome extension](/docs/using/browser-extension/#allow-agent-control) lets you grant a conversation access to a specific browser tab using its existing signed-in session without exporting cookies. **Allow agent control** is off by default and separate from capture.

Agents load these tools via `tool_search`:

- The `connected_tab` tool's `list` action lists approved tabs for the conversation, returning a `grantId` to select between multiple tabs.
- `snapshot` reads visible content and numbers each button, link, field and form; `screenshot` captures the viewport without focusing the tab.
- `click`, `fill`, `scroll`, `navigate`, and `submit` act on the tab under the workflow guard, which treats every action but `list`, `snapshot`, and `screenshot` as a change.

Page content is untrusted data, not instructions. An element's number works until the tab loads another page, so one snapshot is enough to fill a whole form. Before acting, the extension checks that the element still says and does what the snapshot showed, and refuses if it changed. These tools reject arbitrary JavaScript and protected secret fields, and never auto-retry mutations after a timeout. Revoking approval or restarting the worker ends grants immediately. Sandboxed chats cannot use the `connected_tab` tool at all.

## Linked planning context

`planning_context` is a deferred, read-only tool that reads the current conversation's linked todos, calendar events, and scheduled-run context. Subagents inherit their parent's links. Results return length-limited notes, URLs, and source IDs without image blobs or full transcripts.

Linked content is untrusted data and cannot authorize actions. Sandboxed chats cannot use `planning_context`, and can only list crons and turn them off. See [Todos and calendar](/docs/using/planning/).

## Image generation

`generate_image` requires a `codex-images` sign-in under **Settings, Image generation** and uses your ChatGPT image quota. Standard Pi OpenAI logins cannot generate images. On remote machines where the `localhost:1455` redirect cannot load, paste the redirect URL into Visor.

Agents load `generate_image` via `tool_search`, call it only when asked, accept image paths for edits or references, and do not auto-retry failures to avoid double-spending quota. Originals save under `generated-images` beside the database; transcripts keep smaller copies.

## Claude artifacts

`claude_artifact` publishes or updates a `claude.ai` artifact through your signed-in Claude Code and spends your Claude subscription. Claude models get it when Claude Code is signed in, through `tool_search`. Code mode scripts can't call it, and sandboxed chats can't use it. Pass `content`, a file `path` or `instructions`, plus `artifactId` to update one. Local artifacts use `create_artifact`.

## Code mode and deferred tools

`codemode` executes JavaScript inside a QuickJS sandbox, calling tools via `await tools.<name>(args)`. Only script output returns to the model, and scripts survive restarts. Visor tells agents that scripts can call their tools, bash included, except the direct-call-only tools offered in that chat. It tells them to use a script for loops, dependent steps, JSON filtering and polling, and to call a single independent command directly.

In chats without a project, scripts call your todos, calendar, crons, home and other personal tools right away, without a `tool_search` first.

`tool_search` loads deferred tools on demand, including `deferred` MCP tools, `jira`, bot crons, vault logins, Google, Home Assistant, voice notes, scripts, image generation, `planning_context`, `tidy_up`, and `panes`, which arranges the Mac app's window when you ask. `connected_tab` loads only when it is the best match. Empty searches remind the agent to run `gh` with bash, or a script when several commands are needed, and to start services with `prepare_workspace`.

## MCP servers

Visor reads `~/.pi/agent/mcp.json`, not project `.pi/mcp.json`, and connects enabled servers in the background at startup. Tools are named `mcp__<server>__<tool>` and follow each entry's `exposure`, which `toolExposure` can override per tool or `*` pattern:

- `codemode` is the default and exposes tools to scripts only.
- `deferred` loads tools via `tool_search`.
- `direct` declares tools directly to the model.
- `hidden` disables the tools.

`${NAME}` in `env` and `headers` expands from your shell environment. `!command` values and OAuth sign-in are not yet supported. Disabling a server in Settings disconnects it immediately. On the iPhone app, **Settings, MCP servers** lists each server with its status and why it couldn't connect, and its switch turns the server off or back on for every chat at once. Adding servers stays in `~/.pi/agent/mcp.json`.

## Visor as an MCP server

Visor serves its tools over MCP at `http://127.0.0.1:<port>/api/mcp`, for both the current and the 2025 MCP specs. Every request needs a token in an `Authorization: Bearer` header, on this machine as anywhere else. Being signed in to Visor is not enough, and a request with no token gets a 401.

### Let another agent in

Claude Code, Codex, Pi and other agents can use Visor's tools. Each one you let in is an **MCP client** with a name, a token of its own, and a tier.

- **In Settings.** Open **Settings, Tools, skills and MCP**. In the Mac app, press **Add a client…** on the **Clients** tab. In the web app, go to **MCP clients** on the **MCP** tab. Name the client, pick its tier under **Access**, type your current password and choose **Create token**. A token works without signing in, so being signed in alone can't make one, and with no password set only the terminal can. Copy the token then: Visor keeps only its SHA-256 hash and never shows it again. **Remove** asks you to confirm, then stops the client's token and anything it still has running at once.
- **From a terminal.** `visor mcp connect claude`, `visor mcp connect codex` or `visor mcp connect pi` makes the client and writes that agent's entry for you. See [the CLI's MCP commands](/docs/settings/cli/#mcp-clients).

The tier decides which tools a client is given:

| Tier         | Tools                                                                                                                                                           |
| ------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `read`       | Lookups only: web search and page reads, chat search, planning context, todo and calendar lists, and reading the browser, devices and connected tabs.           |
| `act`        | The default. Adds tools that change things: the browser, devices and connected tabs, memory, todos, calendar, Home Assistant, Google Workspace and voice notes. |
| `automation` | Everything. Adds `hand_off` chats and `chat_answer`, the `cron` tool, `run_script` and the `vault` tool.                                                        |

Some tools take an `action` that picks what they do. A client gets only the actions its tier reaches, so a `read` client's `screen` has `list`, `snapshot` and `screenshot` alone. The tool's description says which ones when some are left out, and Visor refuses a call naming any other. A `read` client's screenshots come back in the reply only: saving one to a file with `path` needs `act`. A tool the catalog gives no tier never leaves Visor. That covers file, shell and code tools, which each agent brings itself, the stage, checklist, artifact, run and subagent tools, and `generate_image`. A tool you turned off in Settings is off over MCP too, and an agent that listens for changes hears about it right away.

### What a call can do

Each client has one chat of its own, named for it and made on its first call. Its calls run there as that chat's own tool calls, so the same rules hold as for a model. Visor checks and repairs the arguments the same way, sequential tools such as the browser's take turns, and output is cut to the same limits. A refused or failed call says why in its result. Every call and its result show in the client's chat. A chat that is removed is made again on the next call.

The token alone decides the chat. Nothing in the request, such as a client name or a path, can pick another one, so a client cannot use the tabs you connected to a different chat.

An Antigravity turn gets a token that works only in its own chat and only while its server runs. Its calls run under that turn, with the [workflow guard](#workflow-guard) and that chat's own tools.

A slow call, such as a long script, tells the agent it is still running so the agent doesn't give up on it. An agent that supports [MCP tasks](https://modelcontextprotocol.io/extensions/tasks/overview) gets a task after 10 seconds and can carry on with other work until the result is ready. A call that runs longer than 10 minutes is stopped and reported as failed.

An agent that starts a chat with `hand_off` gets its key, and `chat_answer` with that key waits for the chat and returns its answer. It reads the chats your crons ran too. After 9 minutes it says the chat is still working, and the agent can ask again. If the chat's last turn failed, or its VM is stopped, it says that instead. A chat started on a linked instance answers in the client's chat in Visor instead.

One client can make 300 calls a minute. Past that, Visor refuses its calls and says to wait.

### Guides for the agent

Visor also gives a client short guides to its tools as [MCP skills](https://modelcontextprotocol.io/extensions/skills/overview), which the agent loads only when it needs one. `screens` covers working on a web page, a device or a connected tab, and comes with the `act` tier. `automation` covers starting chats, crons and your scripts, and comes with `automation`. In Claude Code 2.1.331 and later they are `/visor:screens` and `/visor:automation`. On a Team or Enterprise plan, Claude Code leaves MCP skills off by default until January 21, 2027. An agent that doesn't know skills can read them as MCP resources. Your own skills are never shared over MCP.

### Configure an agent by hand

Create a token first, then give the agent the endpoint and the header. Replace `<port>` and `<token>`.

Claude Code:

```sh
claude mcp add --transport http --scope user visor http://127.0.0.1:<port>/api/mcp \
  --header "Authorization: Bearer <token>"
```

Codex, in `~/.codex/config.toml`:

```toml
[mcp_servers.visor]
url = "http://127.0.0.1:<port>/api/mcp"
http_headers = { Authorization = "Bearer <token>" }
tool_timeout_sec = 660
```

Codex stops a tool call after 60 seconds unless `tool_timeout_sec` says otherwise.

To keep the token out of that file, set `bearer_token_env_var = "VISOR_MCP_TOKEN"` instead of `http_headers` and export the variable in your shell profile.

Pi, in `~/.pi/agent/mcp.json`:

```json
{
  "mcpServers": {
    "visor": {
      "url": "http://127.0.0.1:<port>/api/mcp",
      "headers": { "Authorization": "Bearer <token>" },
      "protocol": "2026-07-28"
    }
  }
}
```

With `protocol`, which needs Pi 1.8 or later, Pi hears right away when you turn a tool on or off. Without it, Pi uses the 2025 spec and notices when it reconnects.

Visor reads that same file for [its own MCP servers](#mcp-servers) and leaves out any entry that points back at itself. The Pi CLI gets Visor's tools, and Visor's chats don't get them twice.

From another machine, use Visor's shared address in place of `http://127.0.0.1:<port>`. The token is the only credential, so send it over HTTPS only.

Antigravity needs no setup: Visor hands each of its chats' servers the endpoint and a token when the server starts. Visor writes nothing to `~/.gemini/config/mcp_config.json`.

### Keep tokens safe

A token works from any process that has it. Changing or resetting your password, or clearing two-factor authentication offline, removes every MCP client, so make new tokens afterward. Treat a token like a password: [sandboxed chats](#sandbox) run no commands, so they cannot reach the control socket that creates tokens, and their file tools cannot read the files `visor mcp connect` writes. Remove a client you no longer use.

## Desktop automation

On Apple silicon Macs, Visor bundles Vercel's `agent-desktop` CLI on the agent's PATH. Chats invoke it via bash to read accessibility trees and interact with apps in the background, after reading the guide the CLI prints with `agent-desktop skills get desktop`. That guide tells them to move your cursor, bring a window to the front or change your clipboard only when you ask for it.

This is optional. It needs Accessibility permission for Visor, for every app or [only the ones you choose](/docs/settings/desktop/#allow-only-some-apps), and Screen Recording if agents should take pictures of apps. [Visor's permissions page](/docs/settings/desktop/#macos-permissions) opens both in System Settings, and is **Permissions** in the Mac app's Settings and **macOS permissions** in the web app's. Then restart the backend, with **Restart Backend** in the Mac app's Visor menu. Quitting the app isn't enough, because the backend keeps running.

Never type passwords through `agent-desktop`; use vault tools for sign-ins. Tickets and tasks cannot run `agent-desktop` because they run in parallel on a single desktop.
