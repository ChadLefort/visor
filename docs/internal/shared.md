# @visor/shared

Shared types, Zod schemas, and domain rules for Visor's server and clients under `packages/shared/src/`. CLIs built outside this repository on `VISOR_CLI_PATH` import it too, so an export with one caller here can have another there, like `jira/jira-issues`.

## Where things are

| Path                                           | Contents                                                                               |
| ---------------------------------------------- | -------------------------------------------------------------------------------------- |
| `responses.ts`, `wire.ts`, `api/`              | Shared route response schemas, schema helpers, and API paths                           |
| `home/`, `grid/`                               | Dashboard state, Home cards and grid, greetings, and pins                              |
| `chats/`                                       | Chats, tickets, conversation snapshots and actions, archive, and hand-offs             |
| `transcript/`, `comment-threads/`              | Transcript messages, turns and tool output, and comment threads on code                |
| `sections/`, `order/`                          | Sidebar sections and the saved order of their rows                                     |
| `composer/`                                    | Mentions, slash commands, notes, suggested replies, and uploads                        |
| `tools/`                                       | Agent tool names, display metadata, registration flags, and scopes                     |
| `agents/`                                      | Subagents, council, instructions, memory, and permission prompts                       |
| `skills/`                                      | Managed skill manifests and their install state                                        |
| `navigation/`                                  | Places and views, item pages, and the editable owner keymap                            |
| `settings/`, `setup/`, `auth/`                 | Settings, setup, and sign-in payloads                                                  |
| `workflow/`                                    | Per-stage workflow rules and orchestration                                             |
| `needs-you/`                                   | Needs You items, rows, dismissals, and priority                                        |
| `jira/`, `github/`, `git/`, `ci/`              | Jira, pull requests, Git panel, CI run/log parsing and safe links                      |
| `todos/`, `calendar/`, `crons/`                | Todos, planning and planning links, calendar sources, crons and heartbeat              |
| `link/`, `sharing/`                            | Linked instances and LAN sharing                                                       |
| `browser/`                                     | Chrome extension protocol, browser partitions, and element picks                       |
| `vms/`, `devices/`                             | VMs, and iOS and Android emulators                                                     |
| `panes/`, `layout/`                            | Pane limits, the web's layout rules, the Mac panes tool's wire format, and page sizes  |
| `palette/`, `link-picker/`, `filters/`, `vim/` | Command palette entries, the link picker, filter choices, and prompt Vim keys          |
| `terminal/`, `rex/`                            | Terminals, terminal chat, shell commands, and Rex                                      |
| `cli/`                                         | CLI capabilities, deploy, and managed workspace protocol                               |
| `profile/`, `build/`, `files/`                 | Profile layout and backups, desktop runtime and build versions, atomic writes          |
| `notifications/`, `streams/`, `error-reports/` | Push and notices, live view streams, error report scrubbing                            |
| `projects/`, `sites/`                          | Projects and repositories, browser sites                                               |
| `code/`                                        | Code view types, comment IDs, file mentions, and Vim mappings                          |
| `models/`                                      | Model options and preferences, thinking levels, session usage, and provider usage      |
| `speech/`                                      | Spoken replies and voice roles                                                         |
| `time/`                                        | Clock times shared by schedules, memory reviews, and the frame                         |
| `tasks/`                                       | Local tasks (staged work started from todos)                                           |
| `images/`                                      | Attachments plus local and GitHub images                                               |
| `integrations/`                                | Discord, Google, Home Assistant, Homepage, Beszel, Immich, vault, and connection state |
| `appearance/`                                  | Themes, window appearance, sidebar widths, and stage colors                            |

Small single-purpose directories (`avatars/`, `background/`, `hashing/`, `package-manager/`) aren't listed. The few root files are small cross-cutting helpers and single features such as `site.ts`.

## Using it

Import each module directly by subpath:

```ts
import { type Ticket, TicketSchema } from '@visor/shared/chats/ticket';
import { definition, keyActions } from '@visor/shared/navigation/keybindings';
```

## Working on it

- Put only code shared by server and client here; keep single-side code on that side.
- Define wire formats with `zod/mini` and derive types via `z.infer` so validation and types stay synced. The server parses requests. The web parses responses through `request` and `post` from `@visor/ui/api`, while `call` trusts Hono RPC types for routes the same build serves.
- Add a path to `package.json` `exports` only when another package imports it.

See [the monorepo guide](monorepo.md) for package boundaries.

## Adding an agent tool

Add metadata in `tools/tool-catalog.ts`, then register the server implementation with `toolRegistration(name)` (plus runtime wiring if adding a new feature module). Views read `toolInfo` and `TOOL_NAMES` rather than keeping separate tool lists; dynamic MCP tools use server-provided definitions and shared display fallbacks.

Visor's MCP server never exposes a catalog tool until it opts in with `mcp: 'read' | 'act' | 'automation'` in `tools/tool-catalog.ts` (or per-action under `actions`). Optional title and annotation overrides live in `HINTS` in `tools/agent-mcp.ts`.

Execution, availability checks, and workflow guards remain server-only. `readOnly` marks read-only tools (browser inspection, `web_search`, `web_fetch`, `search_chats`, `chat_answer`, and `planning_context`). A tool that takes an `action` lists its actions under `actions` instead, each with its own `readOnly` and `mcp`. The guard and the MCP server read them through `callInfo`, so an action the catalog doesn't list is neither read-only nor offered over MCP. The guard still inspects screenshot file paths and shell commands. Renamed, merged or removed tools carry no old-name mappings. Anything that reads a tool name, like stored transcripts, offered tool lists, Settings and agent definitions, treats a name the catalog lacks as an unknown tool. That's a generic call on web and iOS, ignored in tool lists, and never an error.
