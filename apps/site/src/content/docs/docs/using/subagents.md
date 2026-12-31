---
title: Subagents
description: How subagents run, where Visor finds their definitions, and what a definition's front matter sets.
---

A subagent is a helper conversation started for one assignment. It shares the parent conversation's directory or worktree and reports back to that conversation rather than directly to you.

## How subagents run

- Agents spawn subagents with `hand_off`, or you can request one directly by starting a message with `@<Name>` or `@subagent`. See [mentions](/docs/using/conversations/#subagents).
- Top-level subagents run in the background by default, report back as a message, keep the conversation running until they finish, and prevent a workflow stage from ending until reported. Pass `background: false` to block until the subagent replies; nested subagents always run in the foreground.
- Pass `resume` with an existing subagent's id to continue a finished or stopped subagent with its history, or steer one that is still running. You can also open a subagent and write in the box at its foot, or start a message with `@agent:<id>`. A council member takes messages from you only while it runs.
- Subagents inherit the parent's tools, optionally narrowed by definition, and read-only stage limits, but never receive conversation-only tools like `stage` or `ask`. See [agent tools](/docs/using/agent-tools/#chats-on-other-instances).
- In the web app, each subagent appears in the Agents panel above the composer, which reopens when a subagent starts or resumes, and opens in its own sheet.
- In the Mac app, subagents are behind a button at the top right of the conversation, under **Subagents** in **Details**, and under **Agents** in the checklist that opens from the conversation's progress button. One opens in the drawer on the right, with **Transcript** and **Result** once it has reported. The iPhone app has the same button and checklist, and opens a subagent in a sheet.

Without a definition, a subagent runs as a general helper using the conversation's model and tools.

## Where definitions come from

Definitions are Markdown files named after the agent, such as `Reviewer.md` for `Reviewer`, read from four directories:

| Directory                                                              | Used by                       |
| ---------------------------------------------------------------------- | ----------------------------- |
| `agents` in the profile directory, `~/.config/visor/agents` by default | Every conversation            |
| Agents directory setting, `~/.pi/agent/agents` by default              | Every conversation            |
| `.visor/agents` in a project                                           | Conversations in that project |
| `.pi/agents` in a project                                              | Conversations in that project |

On name collisions, project definitions override global ones, and Visor's directories override Pi's. `.visor/agents` wins over `.pi/agents`, and profile `agents` wins over Agents directory. Worktrees fall back to their source project if they have no definitions; projectless chats see global definitions only.

Manage definitions in **Settings, Instructions and subagents**, or edit the files directly. See [instructions and subagents](/docs/settings/settings/#subagents) and [paths and ports](/docs/settings/settings/#paths-and-ports). Changes apply immediately without restart. Directories and files may be symlinks, provided file symlinks resolve to `.md`. Each directory holds up to 100 definitions, up to 64 KB per file.

## Write a definition

```markdown
---
description: Read-only reviewer for diffs and changed files.
icon: "\uf002"
color: yellow
model: anthropic/claude-opus-5-6
thinking: high
disallowed_tools: edit, write
---

Review the assigned changes for defects and regression risk. Stay read-only and keep the report short.
```

The filename sets the agent's name using letters, numbers, hyphens, dots, and underscores (up to 80 characters, starting with a letter or number, with no spaces); front matter `name` is ignored. Everything after the YAML front matter is the subagent's prompt, followed by Visor's role and workspace instructions and your [global instructions](/docs/settings/settings/#global-instructions).

### Front matter

Every field is optional:

| Property           | Value                                                                                   | What it sets                                                                                                          |
| ------------------ | --------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------- |
| `description`      | Text, up to 6,000 characters                                                            | Shown in the `@` menu and the agents listed for `hand_off`; defaults to the name                                      |
| `icon`             | One glyph                                                                               | Icon beside the subagent name; defaults to a robot in the web app and an icon for its role in the Mac and iPhone apps |
| `color`            | `red`, `orange`, `yellow`, `green`, `cyan`, `teal`, `blue`, `purple`, `magenta`, `gray` | Icon and name color; defaults to teal                                                                                 |
| `model`            | `provider/model-id`, like `anthropic/claude-opus-5-6`                                   | Model override; defaults to conversation model                                                                        |
| `thinking`         | `off`, `minimal`, `low`, `medium`, `high`, `xhigh`, `max`                               | Thinking level; defaults to conversation level                                                                        |
| `tools`            | YAML list, comma-separated names, or `none`                                             | Allowlist drawn from parent's tools; defaults to all                                                                  |
| `disallowed_tools` | YAML list or comma-separated names                                                      | Tools removed from the subagent                                                                                       |
| `enabled`          | `true` or `false`                                                                       | `false` hides the definition from `@` and `hand_off`                                                                  |

Unknown keys like Pi's `prompt_mode`, `skills`, or `max_turns` are ignored.

### Icon and color

`icon` accepts a single [Nerd Font](https://www.nerdfonts.com/cheat-sheet) glyph bundled in Visor, pasted in quotes or written as an escaped code point like `"\uf002"` or `"\U000f021e"`. `magenta` renders as `purple`. Icons longer than two characters or unknown colors fall back to defaults without failing the definition.

### Model and thinking

An explicit model override from the `@` menu, a model mention placed right beside the subagent, plain-text instructions, or `hand_off`'s `model` parameter overrides the definition's `model`, and `:level` overrides `thinking`. See [mentions](/docs/using/conversations/#subagents). Otherwise the definition's settings apply, then the conversation's. Delegation fails if the chosen model is unavailable or does not support the requested thinking level. [In a VM](/docs/using/vms/#councils-and-subagents-on-antigravity), a definition that names an Antigravity model uses another one instead.

### Turn a definition off

Setting `enabled: false` hides a definition while still shadowing lower-precedence directories, letting a project disable a global agent with the same filename.

## When a definition has a mistake

One invalid file blocks every subagent, not only those in its directory, for `hand_off` and its agent list, the `@` menu, and new chats until fixed. A file in a global directory does this in every conversation, and one in a project does it in that project's conversations. Validation fails on:

- Missing front matter or invalid YAML.
- Empty `description` or one over 6,000 characters.
- `model` without a provider prefix like `claude-opus-5-6`.
- Invalid `thinking` level or non-boolean `enabled`.
- Invalid list or string types, empty strings, or entries of more than 200 characters in `tools` or `disallowed_tools` (validation checks format and length, not tool catalog membership).
- Files over 64 KB, more than 100 definitions in one directory, or a symlink pointing to a non-`.md` file.

A tool name Visor no longer has, in `tools` or `disallowed_tools`, matches nothing, so name the current tool.
