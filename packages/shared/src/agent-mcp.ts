import { toolInfo, type ToolName } from './tool-catalog';

/** Where the backend serves its tools over MCP, and the name clients know it by. */
export const AGENT_MCP_PATH = '/api/mcp';

export const AGENT_MCP_SERVER = 'visor';

/** The same, with the chat the tools that work in one use. */
export const chatMcpPath = (chat: string) => `${AGENT_MCP_PATH}/chats/${encodeURIComponent(chat)}`;

// Antigravity has these of its own.
const NATIVE: readonly ToolName[] = ['read', 'write', 'edit', 'bash', 'find_files', 'grep'];

// A stage's, a run's or Pi's own, or one whose result arrives later as a message the caller never sees.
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

const LEFT_OUT = new Set<string>([...NATIVE, ...WORKFLOW]);

/** Whether Visor hands the tool out over MCP: every tool in its catalog but those above, a stage's own and its hidden ones. */
export const handedOut = (name: string) => {
  const info = toolInfo(name);

  return Boolean(info) && !info?.hidden && info?.scope !== 'development' && !LEFT_OUT.has(name);
};

type Hints = {
  title?: string;
  idempotent?: true;
  /** For one that only adds. */
  destructive?: false;
  /** For one that never leaves this machine. */
  local?: true;
};

// What is known beyond the catalog; the rest is told to a client as the worst case, since a hint a
// tool doesn't earn is one a client may act on.
const HINTS: { readonly [Name in ToolName]?: Hints } = {
  web_search: { title: 'Search the web', idempotent: true },
  web_fetch: { title: 'Read a web page', idempotent: true },
  generate_image: { title: 'Generate an image', destructive: false },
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

/** What a client is told about a tool Visor hands out. */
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
