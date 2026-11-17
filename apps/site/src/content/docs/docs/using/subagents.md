---
title: Subagents
description: How subagents run, where Visor finds their definitions, and what a definition's front matter sets.
---

A subagent is a helper conversation that an agent starts for one assignment. It works in the same folder or worktree as the conversation that started it, and it reports to that conversation, not to you.

## How subagents run

- The conversation's agent starts a subagent with `delegate`, on its own or because you asked. To ask for one yourself, start a message with a definition's name or `@subagent`, like `@Reviewer review the auth changes`. See [mentions](/docs/using/conversations/#subagents).
- By default the agent waits for the subagent's answer. A background subagent works on its own and its report arrives in the conversation as a message. A stage can't end until its background subagents report.
- A subagent gets its conversation's tools, or fewer when its definition says so. It never gets the tools only a conversation may use, like `stage_report` and `ask_question`. In a read-only stage it's read-only too. See [agent tools](/docs/using/agent-tools/#chats-on-other-instances).
- Each subagent shows in Agents with its icon, name and status, and opens in its own sheet.

A subagent started without a definition is a general helper. It runs on the conversation's model with the conversation's tools. A definition gives a subagent its own name, prompt, model, tools and look.

## Where definitions come from

A definition is a Markdown file named after the agent, like `Reviewer.md`. Visor reads four folders:

| Folder                                                              | Used by                       |
| ------------------------------------------------------------------- | ----------------------------- |
| `agents` in the profile folder, `~/.config/visor/agents` by default | Every conversation            |
| The Agents directory setting, `~/.pi/agent/agents` by default       | Every conversation            |
| `.visor/agents` in a project                                        | Conversations in that project |
| `.pi/agents` in a project                                           | Conversations in that project |

All four hold the same kind of file, so a definition works in any of them. Use Visor's folders, Pi's, or both. Visor lists every definition it finds, and the `@` menu marks each one Global or Project.

When two folders define the same name, one wins:

- A project definition replaces a global one.
- At the same level, Visor's folder replaces Pi's. `.visor/agents` wins over `.pi/agents`, and the profile's `agents` wins over the Agents directory.

A worktree uses its own `.visor/agents` and `.pi/agents`, or its source project's when it has neither. A chat without a project gets only the global definitions.

You can add, edit, rename and delete definitions in Settings, Instructions and subagents, or in any editor. See [instructions and subagents](/docs/settings/settings/#subagents).

Visor reads the folders each time it lists agents or delegates, so a new or changed file applies without a restart. Settings, Instructions and subagents sets the Agents directory, on its All projects tab. See [paths and ports](/docs/settings/settings/#paths-and-ports).

A folder can be a symbolic link. So can each file, as long as the link leads to a `.md` file, which suits dotfiles linked one file at a time. A folder holds up to 100 definitions, and a file up to 64 KB.

## Write a definition

```markdown
---
description: Read-only reviewer for diffs and changed files.
icon: "\uf002"
color: yellow
model: anthropic/claude-opus-5-5
thinking: high
disallowed_tools: edit, write
---

Review the assigned changes for defects and regression risk. Stay read-only and keep the report short.
```

The file name is the agent's name, so `Reviewer.md` defines `Reviewer`. Visor ignores a `name` in the front matter. Use letters, numbers and hyphens, with no spaces, so `@` can mention it.

The file starts with YAML front matter. Everything after it is the subagent's prompt. After the prompt, Visor tells the subagent that it is one, where it works and whether it may edit. Your [global instructions](/docs/settings/settings/#global-instructions) apply as well.

### Front matter

Every property is optional.

| Property           | Value                                                                                     | What it sets                                                                                                                                   |
| ------------------ | ----------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------- |
| `description`      | Text, up to 6,000 characters                                                              | What the `@` menu and `list_agents` show, and what an agent reads to choose a subagent. Defaults to the name                                   |
| `icon`             | One glyph                                                                                 | The icon beside the subagent's name. Without one, a robot                                                                                      |
| `color`            | `red`, `orange`, `yellow`, `green`, `cyan`, `teal`, `blue`, `purple`, `magenta` or `gray` | The color of the icon and name. Without one, teal                                                                                              |
| `model`            | `provider/model-id`, like `anthropic/claude-opus-5-5`                                     | The model the subagent runs on. Without one, the conversation's model                                                                          |
| `thinking`         | `off`, `minimal`, `low`, `medium`, `high`, `xhigh` or `max`                               | The thinking level. Without one, the conversation's level                                                                                      |
| `tools`            | Tool names, as a YAML list or separated by commas, or `none`                              | The only tools the subagent may use, out of the ones its conversation has. `none` leaves it no tools. Without the property, it has all of them |
| `disallowed_tools` | Tool names, as a YAML list or separated by commas                                         | Tools taken away from the subagent                                                                                                             |
| `enabled`          | `true` or `false`                                                                         | `false` hides the definition from `@`, `list_agents` and `delegate`                                                                            |

Visor ignores any other property, like `prompt_mode`, `skills` or `max_turns`, so a definition written for Pi works as it is.

### Icon and color

The icon and color show on the subagent's mention chip, in Agents and on its sheet.

- `icon` is a single glyph from a [Nerd Font](https://www.nerdfonts.com/cheat-sheet). Visor includes the glyphs, so you don't need the font installed. Paste the glyph in quotes. Or write its code point in double quotes, like `"\uf002"`, or `"\U000f021e"` for a five-digit one. Visor ignores an icon longer than two characters.
- `color` is one of the ten names in the table. `magenta` shows the same as `purple`. Visor ignores any other name.

An icon or color Visor ignores doesn't stop the definition from working. It shows with the default look.

### Model and thinking

You can name a model when the subagent starts. In the `@` menu, picking a subagent offers its model next, with **Its own model** first. A model right beside a subagent in your message, before or after it, like `@Reviewer @anthropic/claude-opus-5-5:high check the auth`, is the one it runs on, at the start of a message or anywhere else. See [mentions](/docs/using/conversations/#subagents). You can also say it in plain words. An agent names one with `model` in its `delegate` call. Any of these wins over the definition's `model`. A level named with it, like `:high`, wins over `thinking` too. Without a level, the definition's `thinking` applies when that model supports it.

When no model is named, the definition's `model` and `thinking` apply, then the conversation's own.

Delegation fails with an error when the definition's model isn't one you're signed in to, or its model doesn't support its thinking level.

### Turn a definition off

`enabled: false` hides a definition without deleting it. A disabled definition still replaces one of the same name from a folder below it, so a project can turn off a global agent with a file of that name that sets `enabled: false`.

## When a definition has a mistake

Visor checks every definition in a folder when it reads it. One file with a mistake stops the whole list from loading until you fix it. That holds for every conversation that reads the folder. `list_agents` and `delegate` return the error, including a `delegate` that names no definition. The `@` menu can't load definitions, and a new chat doesn't start.

These count as mistakes:

- No front matter, or YAML that doesn't parse
- A `description` that's empty or over 6,000 characters
- A `model` without a provider, like `claude-opus-5-5`
- A `thinking` level that isn't in the table
- An `enabled` that isn't `true` or `false`
- `tools` or `disallowed_tools` that aren't names
- A file over 64 KB, or more than 100 definitions in one folder
- A link that leads to something other than a `.md` file
