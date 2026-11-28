import * as z from 'zod/mini';

import { CurrentPasswordSchema } from './auth';
import { MCP_TIERS, type McpTier, toolInfo, type ToolName } from './tool-catalog';

export const AGENT_MCP_PATH = '/api/mcp';

export const AGENT_MCP_SERVER = 'visor';

export const MCP_TOKEN_PREFIX = 'vmcp_';

export const McpTierSchema = z.enum(MCP_TIERS);

export const DEFAULT_MCP_TIER: McpTier = 'act';

/** Whether a token of tier `held` gets a tool that asks for `needed`. */
export const tierAllows = (held: McpTier, needed: McpTier) =>
  MCP_TIERS.indexOf(needed) <= MCP_TIERS.indexOf(held);

/** What each tier is for, as Settings and the CLI's help say it. */
export const MCP_TIER_INFO: { readonly [Tier in McpTier]: { label: string; description: string } } =
  {
    read: { label: 'Read', description: 'Only tools that look things up.' },
    act: {
      label: 'Act',
      description:
        'Also tools that change things: the browser, memory, todos, calendar, Home Assistant and Google Workspace.',
    },
    automation: {
      label: 'Automation',
      description: 'Everything, including starting chats, crons, your scripts and the login vault.',
    },
  };

export const MAX_MCP_CLIENT_NAME = 60;

export const McpClientNameSchema = z.string().check(
  z.trim(),
  z.minLength(1),
  z.maxLength(MAX_MCP_CLIENT_NAME),
  z.refine((name) => !/\p{Cc}/u.test(name)),
);

export const McpClientSchema = z.object({
  id: z.string(),
  name: z.string(),
  tier: McpTierSchema,
  createdAt: z.number(),
  lastUsedAt: z.optional(z.number()),
});

export type McpClient = z.infer<typeof McpClientSchema>;

export const McpClientsSchema = z.object({ clients: z.array(McpClientSchema) });

export const CreateMcpClientSchema = z.object({
  name: McpClientNameSchema,
  tier: z._default(McpTierSchema, DEFAULT_MCP_TIER),
});

/** A client made over HTTP, which a session alone can't do: the owner types the password too. */
export const NewMcpClientSchema = z.extend(CreateMcpClientSchema, {
  password: CurrentPasswordSchema,
});

/** The one time a client's token leaves Visor. */
export const CreatedMcpClientSchema = z.object({ client: McpClientSchema, token: z.string() });

export type CreatedMcpClient = z.infer<typeof CreatedMcpClientSchema>;

type Hints = {
  title?: string;
  idempotent?: true;
  destructive?: false;
  local?: true;
};

// Unspecified hints default to the worst case so MCP clients don't skip confirmation.
const HINTS: { readonly [Name in ToolName]?: Hints } = {
  web_search: { title: 'Search the web', idempotent: true },
  web_fetch: { title: 'Read a web page', idempotent: true },
  memory: { title: 'Visor memory', local: true },
  search_chats: { title: "Search the owner's chats", idempotent: true, local: true },
  home_assistant: { title: 'Home Assistant' },
  google_workspace: { title: 'Google Workspace' },
  run_script: { title: "Run one of the owner's scripts" },
  cron_list: { title: 'List crons', idempotent: true, local: true },
  cron_save: { title: 'Save a cron', destructive: false, idempotent: true, local: true },
  cron_run: { title: 'Run a cron now', destructive: false, local: true },
  cron_delete: { title: 'Delete a cron', idempotent: true, local: true },
  planning_context: { title: "The owner's day", idempotent: true, local: true },
  todo_list: { title: 'List todos', idempotent: true, local: true },
  todo_add: { title: 'Add a todo', destructive: false, local: true },
  todo_complete: { title: 'Complete a todo', destructive: false, idempotent: true, local: true },
  calendar_list: { title: 'List calendar events', idempotent: true },
  calendar_add: { title: 'Add a calendar event', destructive: false },
};

const humanized = (name: string) => {
  const words = name.replaceAll('_', ' ');

  return words.charAt(0).toUpperCase() + words.slice(1);
};

/** How a catalog tool goes out over MCP; a tool whose catalog entry names no tier never does. */
export const mcpEntry = (name: string) => {
  const info = toolInfo(name);

  if (!info?.mcp) return undefined;

  const hints = HINTS[name as ToolName];
  const readOnly = info.readOnly === true;

  return {
    title: hints?.title ?? info.label ?? humanized(name),
    tier: info.mcp,
    annotations: {
      readOnlyHint: readOnly,
      destructiveHint: !readOnly && hints?.destructive !== false,
      idempotentHint: readOnly || hints?.idempotent === true,
      openWorldHint: hints?.local !== true,
    },
  };
};
