import * as z from 'zod/mini';

import { CurrentPasswordSchema } from '../auth/auth';
import { ownKey } from '../object-keys';
import { callInfo, MCP_TIERS, toolActions, toolInfo } from './tool-catalog';
import type { McpTier, ToolName } from './tool-catalog';

export const AGENT_MCP_PATH = '/api/mcp';

export const AGENT_MCP_SERVER = 'visor';

export const MCP_TOKEN_PREFIX = 'vmcp_';

export const McpTierSchema = z.enum(MCP_TIERS);

export const DEFAULT_MCP_TIER: McpTier = 'act';

export const tierAllows = (held: McpTier, needed: McpTier) =>
  MCP_TIERS.indexOf(needed) <= MCP_TIERS.indexOf(held);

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
  todos: { title: "The owner's todos", destructive: false, local: true },
  calendar_list: { title: 'List calendar events', idempotent: true },
  calendar_add: { title: 'Add a calendar event', destructive: false },
};

const humanized = (name: string) => {
  const words = name.replaceAll('_', ' ');

  return words.charAt(0).toUpperCase() + words.slice(1);
};

const reaches = (held: McpTier, needed: McpTier | undefined) =>
  needed !== undefined && tierAllows(held, needed);

export const mcpEntry = (name: string, held: McpTier) => {
  const info = toolInfo(name);

  if (!info) return undefined;

  const actions = toolActions(name).filter((action) => reaches(held, callInfo(name, action).mcp));

  if (info.actions ? !actions.length : !reaches(held, info.mcp)) return undefined;

  const hint = ownKey(HINTS, name);
  const hints = hint && HINTS[hint];

  const readOnly = info.actions
    ? actions.every((action) => callInfo(name, action).readOnly === true)
    : info.readOnly === true;

  return {
    title: hints?.title ?? info.label ?? humanized(name),
    actions: info.actions ? actions : undefined,
    annotations: {
      readOnlyHint: readOnly,
      destructiveHint: !readOnly && hints?.destructive !== false,
      idempotentHint: readOnly || hints?.idempotent === true,
      openWorldHint: hints?.local !== true,
    },
  };
};

export const leavesVisor = (name: string) => mcpEntry(name, 'automation') !== undefined;
