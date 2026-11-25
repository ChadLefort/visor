# @visor/shared

Types, validation and rules shared by Visor's server and client, for contributors. Paths are under `packages/shared/src/`.

## Where things are

| Path                                    | Holds                                                              |
| --------------------------------------- | ------------------------------------------------------------------ |
| `types.ts`                              | The core types: tickets, messages, tools, models                   |
| `dashboard.ts`, `conversation.ts`       | The dashboard, and a conversation's snapshot and actions           |
| `chats.ts`                              | Starting a chat, and the links a chat or ticket carries            |
| `responses.ts`, `wire.ts`               | Schemas every route shares, and the helpers schemas are built with |
| `tool-catalog.ts`                       | Agent tool names, presentation, registration flags and scopes      |
| `keybindings.ts`                        | Every key the owner can change, the one keymap                     |
| `settings.ts`, `setup.ts`, `auth.ts`    | What the settings, setup and sign-in screens send and receive      |
| `workflow-policy.ts`, `stage-agents.ts` | The rules for what happens at each stage                           |
| `code/`                                 | The Code view's types, comment ids, file mentions and Vim mappings |
| `ci/`                                   | Reading CI runs and logs, and which links out are safe             |
| `models/`                               | Model preferences, thinking levels and provider usage              |
| `tasks/`                                | Local tasks, the staged work a todo starts                         |
| `images/`                               | Attachments, and local and GitHub images                           |
| `integrations/`                         | Discord, Google, Home Assistant, Homepage and the vault            |
| `appearance/`                           | Themes, window look and sidebar widths                             |

Other root files each cover one topic used by a server feature and its web view, such as `crons.ts`, `github.ts`, `notices.ts`, `pins.ts` and `projects.ts`.

## Using it

Each file is imported by its own path:

```ts
import { definition, keyActions } from '@visor/shared/keybindings';
import { type Ticket, TicketSchema } from '@visor/shared/types';
```

## Working on it

- Add only code both server and client read. Code used on one side stays there.
- Define wire formats as `zod/mini` schemas beside their types, derived with `z.infer`, so validation and types cannot drift. The server uses these schemas to parse requests; the client uses them to parse responses.
- Add a file to `package.json` exports only when an external consumer needs it.

The rest of the structure is in [the monorepo guide](monorepo.md).

## Adding an agent tool

Add its metadata to `tool-catalog.ts`, then define and register its server implementation with `toolRegistration(name)`. A file-editing tool previously needed seven edit sites: definition/registration, label, icon, kind, batch group, file role and guard classification. These are now two routine edits; a new feature module may also need runtime wiring. Views use `toolInfo` and `TOOL_NAMES` instead of their own tool lists. Dynamic MCP tools keep their server-provided definitions and shared display fallbacks.

Visor's MCP server offers a new tool to every harness without another edit. If every harness has its own version, or it only makes sense inside a workflow stage, add it to `NATIVE` or `WORKFLOW` in `agent-mcp.ts`.

Execution, availability checks and guard policy stay on the server. `readOnly` classifies browser inspection; the guard still checks a screenshot's optional file path and a shell command's contents. The `todo` entry only renders saved calls from before the checklist rename.
