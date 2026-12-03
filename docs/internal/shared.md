# @visor/shared

Shared types, Zod schemas, and domain rules for Visor's server and clients under `packages/shared/src/`.

## Where things are

| Path                                           | Contents                                                           |
| ---------------------------------------------- | ------------------------------------------------------------------ |
| `types.ts`                                     | Core types: tickets, messages, tools, models                       |
| `responses.ts`, `wire.ts`                      | Shared route response schemas and schema helpers                   |
| `home/`                                        | Dashboard state, Home cards and grid, greetings, and pins          |
| `chats/`                                       | Chats, conversation snapshots and actions, archive, and hand-offs  |
| `composer/`                                    | Mentions, slash commands, notes, suggested replies, and uploads    |
| `tools/`                                       | Agent tool names, display metadata, registration flags, and scopes |
| `agents/`                                      | Subagents, council, instructions, memory, and permission prompts   |
| `navigation/`                                  | Places and views, item pages, and the editable owner keymap        |
| `settings/`, `setup.ts`, `auth/`               | Settings, setup, and sign-in payloads                              |
| `workflow/`                                    | Per-stage workflow rules and orchestration                         |
| `needs-you/`                                   | Needs You items, rows, dismissals, and priority                    |
| `jira/`, `github/`, `git/`, `ci/`              | Jira, pull requests, Git panel, CI run/log parsing and safe links  |
| `todos/`, `calendar/`, `crons/`                | Todos and planning, calendar sources, crons and heartbeat          |
| `link/`, `sharing/`                            | Linked instances and LAN sharing                                   |
| `frame/`                                       | Wall frame wire contract, layout, icons, and weather               |
| `browser/`                                     | Browser pane relay and Chrome extension protocol                   |
| `terminal/`, `rex/`                            | Terminals, terminal chat, shell commands, and Rex                  |
| `cli/`                                         | CLI capabilities, deploy, and managed workspace protocol           |
| `profile/`, `build/`                           | Profile layout and backups, desktop runtime and build versions     |
| `notifications/`, `streams/`, `error-reports/` | Push and notices, live view streams, error report scrubbing        |
| `projects/`, `sites/`                          | Projects and repositories, browser sites                           |
| `code/`                                        | Code view types, comment IDs, file mentions, and Vim mappings      |
| `models/`                                      | Model preferences, thinking levels, and provider usage             |
| `tasks/`                                       | Local tasks (staged work started from todos)                       |
| `images/`                                      | Attachments plus local and GitHub images                           |
| `integrations/`                                | Discord, Google, Home Assistant, Homepage, and vault               |
| `appearance/`                                  | Themes, window appearance, sidebar widths, and stage colors        |

The few root files are small cross-cutting helpers and single features such as `speech.ts` and `devices.ts`.

## Using it

Import each module directly by subpath:

```ts
import { definition, keyActions } from '@visor/shared/navigation/keybindings';
import { type Ticket, TicketSchema } from '@visor/shared/types';
```

## Working on it

- Put only code shared by server and client here; keep single-side code on that side.
- Define wire formats with `zod/mini` and derive types via `z.infer` so validation and types stay synced (server parses requests; client parses responses).
- Add a path to `package.json` `exports` only when another package imports it.

See [the monorepo guide](monorepo.md) for package boundaries.

## Adding an agent tool

Add metadata in `tools/tool-catalog.ts`, then register the server implementation with `toolRegistration(name)` (plus runtime wiring if adding a new feature module). Views read `toolInfo` and `TOOL_NAMES` rather than keeping separate tool lists; dynamic MCP tools use server-provided definitions and shared display fallbacks.

Visor's MCP server automatically exposes new catalog tools to external agents. Add a tool to `NATIVE`, `WORKFLOW`, or `MODEL_ONLY` in `tools/agent-mcp.ts` if external agents already provide it, if it only applies to workflow stages, or if it stays model-only.

Execution, availability checks, and workflow guards remain server-only. `readOnly` marks read-only tools (browser inspection, `web_search`, `web_fetch`, `search_chats`, and `planning_context`). A tool that takes an `action` lists its actions under `actions` instead, each with its own `readOnly` and `mcp`, and the guard and the MCP server read them through `callInfo`, so an action the catalog doesn't list is neither read-only nor offered over MCP. The guard still inspects screenshot file paths and shell commands. Renamed, merged or removed tools carry no old-name mappings. Anything that reads a tool name, like stored transcripts, offered tool lists, Settings and agent definitions, treats a name the catalog lacks as an unknown tool: a generic call on web and iOS, ignored in tool lists, never an error.
