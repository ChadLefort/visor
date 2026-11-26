# @visor/shared

Shared types, Zod schemas, and domain rules for Visor's server and clients under `packages/shared/src/`.

## Where things are

| Path                                    | Contents                                                           |
| --------------------------------------- | ------------------------------------------------------------------ |
| `types.ts`                              | Core types: tickets, messages, tools, models                       |
| `dashboard.ts`, `conversation.ts`       | Dashboard state, conversation snapshots, and actions               |
| `chats.ts`                              | Chat creation and chat/ticket links                                |
| `responses.ts`, `wire.ts`               | Shared route response schemas and schema helpers                   |
| `tool-catalog.ts`                       | Agent tool names, display metadata, registration flags, and scopes |
| `keybindings.ts`                        | Editable owner keymap                                              |
| `settings.ts`, `setup.ts`, `auth.ts`    | Settings, setup, and sign-in payloads                              |
| `workflow-policy.ts`, `stage-agents.ts` | Per-stage workflow rules                                           |
| `code/`                                 | Code view types, comment IDs, file mentions, and Vim mappings      |
| `ci/`                                   | CI run/log parsing and safe outbound links                         |
| `models/`                               | Model preferences, thinking levels, and provider usage             |
| `tasks/`                                | Local tasks (staged work started from todos)                       |
| `images/`                               | Attachments plus local and GitHub images                           |
| `integrations/`                         | Discord, Google, Home Assistant, Homepage, and vault               |
| `appearance/`                           | Themes, window appearance, and sidebar widths                      |

Additional root files cover single server/web features such as `crons.ts`, `github.ts`, `notices.ts`, `pins.ts`, and `projects.ts`.

## Using it

Import each module directly by subpath:

```ts
import { definition, keyActions } from '@visor/shared/keybindings';
import { type Ticket, TicketSchema } from '@visor/shared/types';
```

## Working on it

- Put only code shared by server and client here; keep single-side code on that side.
- Define wire formats with `zod/mini` and derive types via `z.infer` so validation and types stay synced (server parses requests; client parses responses).
- Add a path to `package.json` `exports` only when another package imports it.

See [the monorepo guide](monorepo.md) for package boundaries.

## Adding an agent tool

Add metadata in `tool-catalog.ts`, then register the server implementation with `toolRegistration(name)` (plus runtime wiring if adding a new feature module). Views read `toolInfo` and `TOOL_NAMES` rather than keeping separate tool lists; dynamic MCP tools use server-provided definitions and shared display fallbacks.

Visor's MCP server automatically exposes new catalog tools to external agents. Add a tool to `NATIVE`, `WORKFLOW`, or `MODEL_ONLY` in `agent-mcp.ts` if external agents already provide it, if it only applies to workflow stages, or if it stays model-only.

Execution, availability checks, and workflow guards remain server-only. `readOnly` marks read-only tools (browser inspection, `web_search`, `web_fetch`, `search_chats`, `cron_list`, `planning_context`, `vault_logins`, `todo_list`, and `calendar_list`); the guard still inspects screenshot file paths and shell commands. The legacy `todo` name sits in `SAVED_TOOL_NAMES` alongside `checklist` (outside `TOOL_CATALOG`) only to render historical calls from before the checklist rename.
