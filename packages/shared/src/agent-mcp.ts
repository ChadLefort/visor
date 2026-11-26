import { toolInfo, type ToolName } from './tool-catalog';

export const AGENT_MCP_PATH = '/api/mcp';

export const AGENT_MCP_SERVER = 'visor';

export const chatMcpPath = (chat: string) => `${AGENT_MCP_PATH}/chats/${encodeURIComponent(chat)}`;

const CHAT_MCP_PATH = new RegExp(`^${AGENT_MCP_PATH}/chats/([^/]+)$`);

export const chatIdFromMcpPath = (pathname: string) => {
  const match = CHAT_MCP_PATH.exec(pathname);

  if (!match?.[1]) return undefined;

  try {
    return decodeURIComponent(match[1]);
  } catch {
    return undefined;
  }
};

// Antigravity has these of its own.
const NATIVE: readonly ToolName[] = ['read', 'write', 'edit', 'bash', 'find_files', 'grep'];

// Stage, run, or Pi-internal tools, or async tools whose result arrives later.
const WORKFLOW: readonly ToolName[] = [
  'checklist',
  'tidy_up',
  'create_artifact',
  'ask_question',
  'tool_search',
  'codemode',
  'delegate',
  'list_agents',
  'propose_split',
  'propose_council',
  'message_run',
  'move_run',
  'carry_on_run',
  'stop_run',
];

// Model-only so scripts/MCP can't loop image quota.
const MODEL_ONLY: readonly ToolName[] = ['generate_image'];

const LEFT_OUT = new Set<string>([...NATIVE, ...WORKFLOW, ...MODEL_ONLY]);

export const handedOut = (name: string) => {
  const info = toolInfo(name);

  return Boolean(info) && !info?.hidden && info?.scope !== 'development' && !LEFT_OUT.has(name);
};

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

export const mcpEntry = (name: string) => {
  if (!handedOut(name)) return undefined;

  const hints = HINTS[name as ToolName];
  const readOnly = toolInfo(name)?.readOnly === true;

  return {
    title: hints?.title ?? toolInfo(name)?.label ?? humanized(name),
    annotations: {
      readOnlyHint: readOnly,
      destructiveHint: !readOnly && hints?.destructive !== false,
      idempotentHint: readOnly || hints?.idempotent === true,
      openWorldHint: hints?.local !== true,
    },
  };
};
