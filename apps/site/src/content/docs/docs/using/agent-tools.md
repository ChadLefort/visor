---
title: Agent tools and sandboxing
description: What agents can use in Visor, how the sandbox and workflow guard limit them, and how to turn tools on and off.
---

## Sandbox

Ordinary conversations run without a sandbox, like the Pi CLI. A chat works in its project, its worktree, or a directory you pick. Only you choose that directory, and Visor blocks your home directory, system directories, and hidden directories like `~/.ssh`. See [starting a chat where it works](/docs/using/conversations/#start-a-chat-where-it-works).

Turn on **Run in a sandbox** on a cron when it reads untrusted content such as email, web pages, or issue comments. Sandboxed commands run under bubblewrap on Linux or `sandbox-exec` on macOS, and file and code search tools enforce the same blocked paths. Linux packages recommend bubblewrap for apt and dnf; on Arch, run `pacman -S bubblewrap`.

### When to use it, and when not

Turn the sandbox on for jobs that read external text like mail, web pages, feeds, or issue comments. Prompt injection in external text can try to steer the agent, and the sandbox limits what a steered agent can read or modify.

Leave the sandbox off for jobs that must act as you, including pushing branches, opening pull requests, publishing packages, SSHing to servers, installing tools, or updating macOS. The sandbox removes those capabilities without an override switch.

### What a sandboxed chat can still do

- Search the web, read pages, and use the network from shell commands.
- Read and write files in its chat directory, your projects, and most of your home directory.
- Run local commands such as `git` status, diffs, commits, and clones of public repositories.
- Run your scripts via `run_script`. Scripts run outside the sandbox with their own secrets.
- Use Home Assistant and Google Workspace for the bot's own mail, calendar, tasks, and contacts, without file access.
- Read memory, start chats, and save crons. Any chat it starts or cron it saves is also sandboxed.

### What it can't read

| Protected area                                                                                                            | Exceptions                                                                                                                                                                                                                                                                                               |
| ------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Visor's profile, including `state.sqlite`, connector secrets, vault `bw` data, device credentials, and the control socket | `chats` stays accessible. `memory` and `scripts` are read-only so sandboxed chats cannot poison later memory or edit unsandboxed scripts. `scripts/.env` stays hidden.                                                                                                                                   |
| Other agents' and CLIs' logins                                                                                            | Hides `~/.hermes`, `~/.config/gws`, Bitwarden CLI data, Pi sign-ins and `mcp.json`, Antigravity login and conversations, and Codex and Claude login files, respecting `PI_CODING_AGENT_DIR`, `CODEX_HOME`, `CLAUDE_CONFIG_DIR`, and `BITWARDENCLI_APPDATA_DIR`. The rest of Pi's directory is read-only. |
| Other harnesses' MCP configs, which hold tokens                                                                           | Hides `~/.claude.json`, `~/.codex/config.toml`, and `~/.gemini/config/mcp_config.json`, respecting `CODEX_HOME` and `CLAUDE_CONFIG_DIR`.                                                                                                                                                                 |
| Headless Chrome profile under `~/.local/share/visor`                                                                      | Cookies and saved sign-ins stay hidden.                                                                                                                                                                                                                                                                  |
| Rex's directory, `~/Library/Application Support/rex` on macOS or `rex` in `$XDG_RUNTIME_DIR` on Linux                     | Its control socket types into Rex panes, which run outside the sandbox, so it stays hidden even before Rex starts, respecting `REX_SERVER`.                                                                                                                                                              |

### What it can't sign in with

A sandboxed chat has no credentials to push or publish as you:

- GitHub and GitLab CLI logins in `~/.config/gh`, `~/.config/hub` and `~/.config/glab-cli`, so `gh` runs signed out.
- SSH keys and agents, including `~/.ssh`, the SSH agent, and the 1Password agent on macOS.
- Signing keys in `~/.gnupg`.
- Git credentials in `~/.git-credentials` and `~/.netrc`, the credential cache, and the macOS Keychain, which also covers Keychain-only logins like Claude Code's.
- Package registries and cloud logins, including `~/.npmrc`, `~/.yarnrc.yml`, `~/.pypirc`, Cargo, RubyGems, `~/.docker/config.json`, `~/.aws`, `~/.azure`, `~/.config/gcloud`, `~/.kube`, Terraform, and the 1Password CLI.
- Linux desktop session bus and keyring sockets.

Commands like `git push`, `gh pr create`, `npm publish`, and `ssh` fail as if you never signed in. Tokens stored inside a project's `.git/config` or `.env` are not hidden because they belong to the project.

### What it can't change

Files that run automatically outside the sandbox open read-only. That includes shell startup files, Git and Bun config, the Antigravity server, login items, command directories like Homebrew, your scripts, memory, and Pi settings. Sandboxed chats cannot install tools with Homebrew or edit `.zshrc`.

Sandboxed commands also cannot rename, delete, or replace parent directories of protected paths, including your home directory and `~/.config`. Other files inside them stay writable.

Sandboxed chats lose host-acting tools. They cannot write memory, prepare workspaces or services, control browser tabs or devices, delete crons they could not have created, or use Google Drive, attachments, or file operations in Google Workspace.

### What the sandbox doesn't do

The sandbox protects only the listed paths. Other files in your home directory stay readable, and outbound network access stays open, so a steered agent could still exfiltrate readable files or use your scripts, Home Assistant, and bot mail.

Platform limits:

- **Local ports.** macOS blocks the DevTools ports and Visor's own port. Bubblewrap on Linux cannot block individual ports, so Linux sandboxed commands can reach configured Chrome DevTools ports and Visor's port. Visor's port still asks for a sign-in or an [MCP token](#visor-as-an-mcp-server), and a sandboxed command can read neither.
- **Missing or symlinked dotfiles on Linux.** Bubblewrap protects existing files, not paths that do not exist yet. A command on Linux could create a missing `~/.zshenv` or replace a symlinked dotfile, though the symlink target stays read-only. macOS blocks both.
- **Root and setuid Linux.** When Visor runs as root on Linux or bubblewrap is setuid, sandboxed commands get an isolated PID namespace, so background jobs exit with the command, and drop root privileges. They cannot `chown`, write files owned by other users, bind ports below 1024, or run `apt-get` or `ping`. If a container blocks PID namespaces, sandboxed commands fail closed instead of running unconfined.
- **Antigravity models.** Refused in sandboxed chats because Antigravity's built-in file and shell tools run locally on the host inside the Antigravity ACP server outside Visor's sandbox.

### Failure and inheritance rules

Sandboxed chats stay sandboxed. Their `cron` tool cannot disable sandboxing on a cron, and any cron or chat they create inherits the sandbox.

If bubblewrap is unavailable on Linux, sandboxed chats refuse all commands rather than running unconfined, and the cron editor flags this. On macOS, launchd blocks loading jobs from a sandboxed process, so `brew services restart` can stop a service and fail to restart it. Leave sandboxing off for machine-maintenance crons.

## Workflow guard

Staged work never merges, deploys, or pushes the default branch, and Research and Branch stages are read-only.

- **Write stages and chats.** `psql` runs any query, `docker` runs any subcommand, and `curl` accepts any method, flag, output, or variable, except GitHub API requests that deploy or merge.
- **Read-only stages.** Commands may redirect output to the temp directory, run read-only `psql -c` queries, run `docker ps`, and run `curl` without sending payloads or writing files. Quoted variables in such URLs, like `curl -s "http://localhost:$PORT/health"`, are allowed.
- **Read-only shell allowlist.** Every command in the pipeline must be known read-only. That covers Git read commands and plumbing (`git merge-base`, `git ls-tree`, `git rev-list`, `git cat-file`, `git show-ref`, single-arg `git symbolic-ref`, `git config --get`, `git tag --list`, `git stash list`, `git stash show`, `git worktree list`), standard text and file utilities (`test`, `[`, `nl`, `readlink`, `realpath`, `printf` without `-v`, `du`, `date` without setting the clock, `column`, `tac`, `comm`, `shasum`), and `env` or `xargs` wrapping them.
- **Variables and expansions in read-only stages.** `$(...)`, backticks, and plain-word variables like `base=main; git diff "$base"...HEAD` are allowed when inner commands are read-only. All-caps environment variables like `PATH`, `HOME`, or `GIT_DIR` are refused unless they only set colors, time zone, locale, database connection, or `cat` as pager. Arithmetic, subscripts, `test -v`, and dynamic arguments to tools whose flags can write, like `git log "$x"`, are refused.
- **Refusals.** A refusal names the first non-read-only program, subcommand, and flag, such as `bun install`, never other arguments that might contain secrets. Code runners like `awk`, `node`, and `python3` stay blocked in read-only stages.
- **Ticket-spawned chats.** A chat started by a ticket's agent keeps the ticket's guard rules, except it may transition the linked Jira ticket when you ask, like Publish does. Comments and other Jira writes stay blocked.
- **Loops and dynamic commands.** A `for` loop over plain words checks each word, so `for t in lint test; do bun run $t; done` works. Dynamic commands where an unknown variable could merge, deploy, push, or change Jira, like `visor $x` becoming `visor deploy`, are refused.
- **Scope.** The guard inspects the command itself, not what scripts like `bash release.sh`, Makefile targets, or `node -e` do internally. Protect your default branch on GitHub too.

Refused calls appear like normal failed tool calls. Three consecutive refusals on the same tool in one turn end the turn until your next message.

## Workflows and splits

Agents load these tools on demand via `tool_search`.

- **`choose_workflow`.** Switches staged work to another of your [workflows](/docs/settings/settings/#workflows) by ID or name and returns its first stage instructions. Shown only when you have multiple workflows, and unavailable to subagents and general chats. Refuses plain chats, work whose first stage already reported, unknown workflow names, or work where you have not sent a message since it started, so ticket text alone cannot trigger a switch. You can also switch directly with [`@workflow:`](/docs/using/conversations/#workflows).
- **`council`.** Proposes, starts, follows, and stops your [councils](/docs/using/councils/). It is one tool whose `action` picks what it does:
  - `propose` displays a council in a card above the composer with `council` and `request`, then ends the turn until you press Start. Used when you name a council in plain words but want to look at it first. Refuses if no runnable councils exist, the name is invalid, `request` is empty, or another council is already active in the conversation.
  - `start` starts a council at once when you ask in words to run or retry it, with the same checks as the card's **Start**. A card already up for that council starts as you left it. Refuses until you have written since the work or its last council started, for councils from the project's own files, while another council's stage card holds the stage, and for everything `propose` refuses.
  - `status` reports the latest council's phase and each member's model, state, and error.
  - `stop` stops the working council like **Stop council** on its panel, or only one `member` such as `Worker 2`, whose reviewers hear it stopped.
- **`run`.** Starts and steers [runs](/docs/using/orchestration/), and runs commands on other linked instances. `action` picks what it does:
  - `start` proposes up to 12 `parts`, each with a title, brief, and optional `project`, `workflow`, `chat` for a plain chat, `model`, `instance`, and in chats `stopsAfter`. It ends the turn until you press Start. Chats can propose runs anytime regardless of the Orchestrator switch; staged work requires Orchestrator on and splits by finishing the first stage with `stage` and `split: true`, then proposes in Split and Run. Refuses runs, Visor-started chats, sandboxed chats, memory reviews, staged work when Orchestrator is off or outside split stages, and invalid `stopsAfter` stages.
  - `message` sends a reply, steer, or extra work to `run`, a run this conversation started, found by key or title. Runs see nothing else from the orchestrator, so the message must be self-contained. Resumes handed-back runs and refuses unstarted or stopped runs; only you can resume a stopped run in its own conversation.
  - `continue` advances a handed-back chat run through a later `stage` in the same conversation and worktree. See [carry on](/docs/using/orchestration/#carry-on). Refuses remote runs, plain-chat runs, runs that have not handed back, non-later stages, or calls before you have sent a message since the runs started.
  - `stop` stops an active run on request. The run keeps its work and counts as settled for the Run stage. Warns if a remote instance is unreachable.
  - `move` [moves a run](/docs/using/orchestration/#move-a-run) to another linked `instance` or back here, with an optional `note` added to the new brief. Refuses until you have sent a message since the split started.
  - `exec` [runs a shell command on another instance](/docs/using/orchestration/#run-a-command-on-another-instance) against the conversation's current work, uncommitted changes included, without starting a run. It needs no approval from you, and the exit code and the end of the output come back as a report.

All chats have `run`, even without a project or with Orchestrator off.

## Chats on other instances

`hand_off` with `action: chat` starts a new chat with an optional `model`, written as `provider/model` or `provider/model:level`, and on linked instances an optional `instance` name. Agents use it for plain-text requests; [`@` mentions](/docs/using/conversations/#mention-instances-models-subagents-and-files) start remote chats immediately on send.

- **Local vs. remote.** Without `instance`, the chat starts locally. With `instance`, Visor sends the request over the instance link and matches the project by Git origin remote, falling back to a general chat. The remote chat inherits the asking conversation's limits and sandbox, links back, and uses the target's default model if none is specified.
- **Reports and completion.** A card links to the remote chat. Every completed turn or wait for a question, approval, or blocker reports back once as written, under the instance badge. Visor retries unreachable instances every minute for a day and stops watching after a week of inactivity.
- **Coordinating multiple remote chats.** While other remote chats are still active, incoming reports enter context without triggering a turn. The last report wakes the agent once, with a one-hour timeout per chat so stragglers do not block forever. The agent replies only if it has something to add; otherwise it calls `nothing_to_add`, available once a conversation hands work to another instance, to stay silent.
- **Continuing a remote chat.** Pass `chat` with the key of a chat this conversation started to send a follow-up message instead of starting a new chat. It keeps context, unarchives archived chats, and accepts a new `model`.
- **Restrictions.** Chats started by Visor, including remote chats, agent-started chats, and [split](/docs/using/orchestration/) runs, cannot start further chats. Read-only stages and tasks without a repository cannot start chats. Only authenticated linked instances can start, continue, or report on chats they own.

Subagent discovery and delegation:

- **Agents to hand off to.** Each conversation that has `hand_off` sees the enabled global definitions plus the project's `.visor/agents` and `.pi/agents` in its instructions, so it needs no call to find them. Project definitions override global ones, worktrees fall back to their source project, and plain chats see global definitions only. Each listing shows the first 300 characters of a description. Changing **Agents directory** in Settings, Instructions and subagents applies from the next reply. See [subagents](/docs/using/subagents/).
- **`hand_off`.** `action: subagent` starts a background subagent inside the conversation that reports back (pass `background: false` to wait for its answer, or `resume` with an existing subagent id to continue or steer it); `action: chat` starts a chat of its own that shows under Chats. Leading `@<AgentName>` or `@subagent` mentions instruct the agent to call `hand_off` with `action: subagent`. An optional `model` overrides the definition's `model` and `thinking` front matter, which otherwise override the caller's model. An optional `todo` names the checklist item the subagent takes on, and the checklist then shows that subagent on the item.
- **Subagent limits.** Subagents report to the parent conversation, not to you. They never receive `stage`, `prepare_workspace`, `ask`, `tidy_up`, `choose_project`, `choose_workflow`, `council`, or `run`, and `hand_off` refuses them a chat. They share the parent's worktree and dev servers, and keep their own `checklist` separate from the conversation's. If a subagent exits without writing an answer due to three refusals, a stop, or an error, the parent receives the reason and last output, and Agents marks it blocked.

Each conversation's instructions include a short, capped list of linked instances, each with whether it's reachable, whether it has or can clone the conversation's repository, and whether it's busy with runs or commands, plus available models with the current model listed first. Agents use that list to resolve names like "the studio Mac" or "Opus" without extra tool calls.

## Enable tools and skills

Open **Settings, Tools, skills and MCP** to toggle tools, skills, and MCP servers without restarting. The Skills tab also sets the Skills directory. Each tab has a text filter and a status or scope menu for **Every chat**, **Project chats and tickets**, or **General chats**.

- **Groups.** Tools split into **Sent with every chat** and **Loaded on demand**. Skills split into **Bundled with Visor** and **Your own**. Each group header shows its count, enabled count, and estimated token cost. Select a row to inspect its full description, scope, load mode, size, or source.
- **Chat scopes.** **General chats** are chats outside projects, including voice, the heartbeat, and projectless Discord chats and crons. **Project chats and tickets** cover project chats and all tickets. Subagents inherit their parent's enabled tools.
- **Locked tools.** `stage` and `prepare_workspace` stay locked on for stages, and core routing and orchestration tools (`tool_search`, `choose_project`, `choose_workflow`, `council`, and `run`) are also locked on. `nothing_to_add` is hidden and always enabled so agents do not echo remote reports. Disabling any other tool takes effect on the next agent reply. A name Visor no longer has, in Settings or an agent's `disallowed_tools`, turns nothing off, and older conversations show calls to such tools as plain tool calls.
- **Skills.** Agents see enabled skills' descriptions and `SKILL.md` paths and read them as needed. Disabling a skill here affects Visor only. Skills with `disable-model-invocation` in front matter show a lock and run only via slash command; toggling **On slash command only** in the skill's details edits `SKILL.md` directly. You can run any skill manually, even disabled ones, with `/skill:name`.

## Questions and suggested replies

`ask` ends a turn by asking you something, and its `waiting` flag says whether the run waits for your answer. With `waiting: false` it shows 2 to 4 short reply buttons in a card [above the composer](/docs/using/conversations/#pick-a-suggested-reply), with an optional `question` heading up to 120 characters. Nothing blocks on it; you can pick a button or type your own reply. Only main conversations use it; subagents put choices in their report.

Agents must write their response as normal message text before offering replies in the same turn. When a call comes without text, Visor keeps its buttons and asks the agent to write its answer, then shows them under that answer once the turn ends. A second text-free call in the same turn ends it on the buttons with a [note under your message](/docs/using/conversations/#pick-a-suggested-reply).

A waiting `ask`, the default, is for blocking choices the agent cannot proceed without and temporarily replaces the composer. With a `command`, it asks permission for a Jira change Visor refused: the prompt shows the command with **Allow** and **Decline**, and Visor runs it once only if you allow it. Turns ending in either kind of `ask` count as [waiting on the owner](/docs/using/sidebar-and-needs-you/#answer-what-visor-asked), send a notification with the question or options, and persist in the transcript across restarts.

## Web search and page reads

Agents search with `web_search` and read pages with `web_fetch`.

- `web_search` uses Brave when `BRAVE_SEARCH_API_KEY` is set, otherwise Firecrawl with `FIRECRAWL_API_KEY`.
- `web_fetch` uses Firecrawl's Markdown scrape when `FIRECRAWL_API_KEY` is set, falling back to direct fetch.
- `web_fetch` reads only public pages. It refuses this computer, your local network and other private ranges, Tailscale's `100.64.0.0/10` included, whether named by address or by a name that resolves to one, and follows a redirect only to another public page. For a local dev server, agents use [Visor's browser](#visors-browser-and-devices) or a shell command such as `curl` instead.

Both keys are read from your shell profile like `JIRA_API_TOKEN`, never stored by Visor, and cleared in demo mode.

To switch providers, for example when one runs out of credits, pick **Web search** or **Reading web pages** in **Settings, Tools, skills and MCP** on the web and desktop, or in **Settings, Web search** in the iPhone app. **Automatic**, the default, follows the order above: search tries Brave, then Firecrawl, and page reads try Firecrawl, then read the page directly. A pinned provider is used alone: if its key is missing, the tool fails instead of falling back. Both show whether Visor found each key.

## Artifacts

`create_artifact` publishes an HTML, Markdown, SVG, or Mermaid page inside the conversation, with no size limit and full version history until you delete the artifact or conversation.

Agents pass `content` inline or a file `path` to keep large pages out of the transcript. In HTML artifacts, local `src` image paths relative to the HTML file or working directory are embedded as `data:` URLs. Sandboxed conversations cannot publish protected paths or images.

HTML artifacts render in a sandboxed iframe with an opaque origin, so they have no cookies, localStorage, or access to Visor, while still allowing HTTPS scripts, styles, fonts, media, `fetch`, and WebSockets.

## Visor's browser and devices

Agents interact with dedicated browser pages and local mobile devices through the `screen` tool, whose `action` picks what it does. With [code mode](#code-mode-and-deferred-tools) enabled, the tool is loaded from the start, so code mode scripts can chain page steps and the agent can call `screenshot` itself. With code mode off, staged runs still load it from the start; other chats load it with one `tool_search`.

`list` lists both browser pages in the [desktop browser pane](/docs/settings/desktop/#conversation-browser) or a private context in configured Chrome, and local [iOS simulators and Android emulators](/docs/using/devices/).

- **`open` and `navigate`.** Accept `http://`, `https://` including basic auth, and `file://` URLs. Sandboxed chats allow HTTP and HTTPS only. Both wait up to 20 seconds for the server to respond; slow or failed pages stay open in `list` so the agent can inspect and retry.
- **`snapshot`.** Reads the accessibility tree and numbers elements for `click` and `type`, redacting input and credential values. Element numbers remain valid for up to two minutes on the same document across clicks, fills, and partial snapshots. Pages over 60,000 elements or 32 MB fall back to screenshots.
- **`fill_credential`.** Fills keys ending in `_EMAIL`, `_PASSWORD`, or `_USERNAME` from `.env.agent.local` in the working directory, restricted to loopback or `.localhost` pages.
- **`screenshot`.** Captures the visible viewport or device screen, waiting up to 5 seconds for loading pages, and shrinks it for the transcript. Passing `path` also saves a full-size PNG, which counts as a file edit restricted to the worktree outside read-only stages and subject to sandbox rules. The workflow guard treats any `screen` call with a `path` this way.
- **Devices.** Simulators and emulators have no accessibility tree, so agents work from screenshots with `click`, `swipe`, `type` using US keyboard characters on simulators, `press` for Home, lock, app switcher, Enter, Backspace, rotate, or Android back, and `boot`. Sandboxed chats cannot access devices.

Failed clicks or fills report the safe reason without leaking page text or secrets, such as a missing, disabled, read-only, or framed element, a non-text or password field, or page navigation. Chrome timeouts are 10 seconds for snapshots and screenshots and 2 seconds for other commands. The `connected_tab` tool's `screenshot` is separate and only for extension-connected tabs.

## Connected Chrome tabs

The [Chrome extension](/docs/using/browser-extension/#allow-agent-control) lets you grant a conversation access to a specific browser tab using its existing signed-in session without exporting cookies. **Allow agent control** is off by default and separate from capture.

Agents load these tools via `tool_search`:

- The `connected_tab` tool's `list` action lists approved tabs for the conversation, returning a `grantId` to select between multiple tabs.
- `snapshot` reads visible content with temporary node references; `screenshot` captures the viewport without focusing the tab.
- `click`, `fill`, `scroll`, `navigate`, and `submit` act on the tab under the workflow guard, which treats every action but `list`, `snapshot`, and `screenshot` as a change.

Page content is untrusted data, not instructions. Node references expire on page changes or after any mutation, so agents must re-snapshot before acting again. These tools reject arbitrary JavaScript and protected secret fields, and never auto-retry mutations after a timeout. Revoking approval or restarting the worker ends grants immediately. Sandboxed chats cannot use the `connected_tab` tool at all.

## Linked planning context

`planning_context` is a deferred, read-only tool that reads the current conversation's linked todos, calendar events, and scheduled-run context. Subagents inherit their parent's links. Results return length-limited notes, URLs, and source IDs without image blobs or full transcripts.

Linked content is untrusted data and cannot authorize actions. Sandboxed chats cannot use `planning_context`, cannot manage crons carrying private linked context, and cannot enable or run unsandboxed crons. See [Todos and calendar](/docs/using/planning/).

## Image generation

`generate_image` requires a `codex-images` sign-in under **Settings, Image generation** and uses your ChatGPT image quota. Standard Pi OpenAI logins cannot generate images. On remote machines where the `localhost:1455` redirect cannot load, paste the redirect URL into Visor.

Agents load `generate_image` via `tool_search`, call it only when asked, accept image paths for edits or references, and do not auto-retry failures to avoid double-spending quota. Originals save under `generated-images` beside the database; transcripts keep smaller copies.

## Claude artifacts

`claude_artifact` publishes or updates a `claude.ai` artifact through your signed-in Claude Code and spends your Claude subscription. Claude models get it when Claude Code is signed in, through `tool_search`. Code mode scripts can't call it, and sandboxed chats can't use it. Pass `content`, a file `path` or `instructions`, plus `artifactId` to update one. Local artifacts use `create_artifact`.

## Code mode and deferred tools

`codemode` executes JavaScript inside a QuickJS sandbox, calling tools via `await tools.<name>(args)`. Only script output returns to the model, and scripts survive restarts. Visor tells agents that scripts can call their tools, bash included, except the direct-call-only tools offered in that chat, and to use one for loops, dependent steps, JSON filtering and polling, while one independent command stays a direct call.

`tool_search` loads deferred tools on demand, including `deferred` MCP tools, bot crons, vault logins, Google, Home Assistant, voice notes, scripts, image generation, `planning_context`, and `tidy_up`. `connected_tab` loads only when it is the best match. Empty searches remind the agent to run `jira` and `gh` with bash, or a script when several commands are needed, and to start services with `prepare_workspace`.

## MCP servers

Visor reads `~/.pi/agent/mcp.json`, not project `.pi/mcp.json`, and connects enabled servers in the background at startup. Tools are named `mcp__<server>__<tool>` and follow each entry's `exposure`, which `toolExposure` can override per tool or `*` pattern:

- `codemode` is the default and exposes tools to scripts only.
- `deferred` loads tools via `tool_search`.
- `direct` declares tools directly to the model.
- `hidden` disables the tools.

`${NAME}` in `env` and `headers` expands from your shell environment. `!command` values and OAuth sign-in are not yet supported. Disabling a server in Settings disconnects it immediately. On the iPhone app, **Settings, MCP servers** lists each server with its status and why it couldn't connect, and its switch turns the server off or back on for every chat at once. Adding servers stays in `~/.pi/agent/mcp.json`.

## Visor as an MCP server

Visor serves its tools over MCP at `http://127.0.0.1:<port>/api/mcp`, for both the current and the 2025 MCP specs. Every request needs a token in an `Authorization: Bearer` header, on this machine as anywhere else. Being signed in to Visor is not enough, and a request with no token gets a 401.

### Let a harness in

Each harness you let in is an **MCP client** with a name, a token of its own, and a tier.

- **In Settings.** Open **Settings, Tools, skills and MCP, MCP**, name the client under **MCP clients**, pick its tier, type your current password and choose **Create token**. A token works without signing in, so being signed in alone can't make one, and with no password set only the terminal can. Copy the token then: Visor keeps only its SHA-256 hash and never shows it again. **Remove** stops a client's token at once.
- **From a terminal.** `visor mcp connect claude`, `visor mcp connect codex` or `visor mcp connect pi` makes the client and writes that harness's entry for you. See [the CLI's MCP commands](/docs/settings/cli/#mcp-clients).

The tier decides which tools a client is given:

| Tier         | Tools                                                                                                                                                           |
| ------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `read`       | Lookups only: web search and page reads, chat search, planning context, todo and calendar lists, and reading the browser, devices and connected tabs.           |
| `act`        | The default. Adds tools that change things: the browser, devices and connected tabs, memory, todos, calendar, Home Assistant, Google Workspace and voice notes. |
| `automation` | Everything. Adds `hand_off` chats, the `cron` tool, `run_script` and the `vault` tool.                                                                          |

A tool whose `action` picks what it does comes with only the actions its tier reaches, so a `read` client gets `screen` with `list`, `snapshot` and `screenshot` alone, and a call naming another action is refused. A `read` client's screenshots come back in the reply only: saving one to a file with `path` needs `act`. A tool the catalog gives no tier never leaves Visor. That covers file, shell and code tools, which each harness brings itself, the stage, checklist, artifact, run and subagent tools, and `generate_image`. A tool you turned off in Settings is off over MCP too.

### What a call can do

Each client has one chat of its own, named for it and made on its first call. Its calls run there as that chat's own tool calls, so the same rules hold as for a model: arguments are checked and repaired the same way, sequential tools such as the browser's take turns, output is cut to the same limits, and a refused or failed call says why in its result. Every call and its result show in the client's chat. A chat that is removed is made again on the next call.

The token alone decides the chat. Nothing in the request, such as a client name or a path, can pick another one, so a client cannot use the tabs you connected to a different chat.

An Antigravity turn gets a token that works only in its own chat and only while its server runs. Its calls run under that turn, with the [workflow guard](#workflow-guard) and that chat's own tools.

A call that runs longer than 10 minutes is stopped and reported as failed.

### Configure a harness by hand

Create a token first, then give the harness the endpoint and the header. Replace `<port>` and `<token>`.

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
```

To keep the token out of that file, set `bearer_token_env_var = "VISOR_MCP_TOKEN"` instead of `http_headers` and export the variable in your shell profile.

Pi, in `~/.pi/agent/mcp.json`:

```json
{
  "mcpServers": {
    "visor": {
      "url": "http://127.0.0.1:<port>/api/mcp",
      "headers": { "Authorization": "Bearer <token>" }
    }
  }
}
```

Visor reads that same file for [its own MCP servers](#mcp-servers) and leaves out any entry that points back at itself, so the Pi CLI gets Visor's tools and Visor's chats do not get them twice.

From another machine, use Visor's shared address in place of `http://127.0.0.1:<port>`. The token is the only credential, so send it over HTTPS only.

Antigravity needs no setup: Visor hands each of its chats' servers the endpoint and a token when the server starts. Visor writes nothing to `~/.gemini/config/mcp_config.json`.

### Keep tokens safe

A token works from any process that has it. Changing or resetting your password, or clearing two-factor authentication offline, removes every MCP client, so make new tokens afterward. Treat a token like a password: [sandboxed chats](#sandbox) cannot read the files `visor mcp connect` writes, cannot reach Visor's port on macOS, and cannot reach the control socket that creates tokens. Remove a client you no longer use.

## Desktop automation

On Apple silicon Macs, Visor bundles Vercel's `agent-desktop` CLI on the agent's PATH along with its skill. Chats invoke it via bash to read accessibility trees and interact with apps in the background, or send real cursor and keyboard input when needed.

Grant Accessibility permission to Visor in System Settings, Privacy & Security, or via [Visor's permissions page](/docs/settings/desktop/#macos-permissions), then restart the backend.

Never type passwords through `agent-desktop`; use vault tools for sign-ins. Tickets and tasks cannot run `agent-desktop` because they run in parallel on a single desktop.
