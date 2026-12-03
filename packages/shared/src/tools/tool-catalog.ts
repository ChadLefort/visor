import { mirrorKeys, objectKeys, ownKey } from '../object-keys';

export const MCP_TIERS = ['read', 'act', 'automation'] as const;

export type McpTier = (typeof MCP_TIERS)[number];

export type ToolKind = 'command' | 'file' | 'edit' | 'web' | 'mcp' | 'other';

export type ActionMetadata = { readOnly?: boolean; mcp?: McpTier };

export type ToolMetadata = {
  label?: string;
  kind?: ToolKind;
  icon?:
    | 'file'
    | 'edit'
    | 'terminal'
    | 'flag'
    | 'folder'
    | 'agent'
    | 'checklist'
    | 'question'
    | 'search'
    | 'globe'
    | 'image';
  batch?: 'read' | 'write' | 'edit' | 'command' | 'search' | 'page' | 'browser' | 'image' | 'agent';
  role?: 'read' | 'write' | 'edit' | 'command';
  required?: boolean;
  deferred?: boolean;
  scope?: 'development' | 'personal';
  connectedTab?: boolean;
  readOnly?: boolean;
  standalone?: boolean;
  standaloneActions?: readonly string[];
  hidden?: boolean;
  attachment?: boolean;
  /** The least an MCP token's tier must be to get the tool; without one it never leaves Visor. */
  mcp?: McpTier;
  actions?: { readonly [action: string]: ActionMetadata };
};

// Missing flags are false; tools without a scope are available to every conversation.
export const TOOL_CATALOG = {
  read: { label: 'Read', kind: 'file', icon: 'file', batch: 'read', role: 'read' },
  write: { label: 'Write', kind: 'edit', icon: 'edit', batch: 'write', role: 'write' },
  edit: { label: 'Edit', kind: 'edit', icon: 'edit', batch: 'edit', role: 'edit' },
  bash: {
    label: 'Run command',
    kind: 'command',
    icon: 'terminal',
    batch: 'command',
    role: 'command',
  },
  find_files: {},
  grep: { kind: 'file' },
  stage_report: {
    label: 'Stage report',
    icon: 'flag',
    required: true,
    scope: 'development',
    standalone: true,
  },
  return_to_stage: { scope: 'development' },
  link: { scope: 'development' },
  comment: { scope: 'development' },
  // Antigravity's own turn, which the provider asks for in place of a model's reply.
  antigravity: { hidden: true, deferred: true },
  ask_question: { label: 'Ask a question', icon: 'question', standalone: true },
  suggest_replies: { hidden: true },
  nothing_to_add: { hidden: true, required: true, deferred: true },
  checklist: { label: 'Update checklist', icon: 'checklist' },
  tidy_up: { label: 'Tidy up', deferred: true },
  list_services: { label: 'List services', required: true, scope: 'development' },
  prepare_workspace: {
    label: 'Prepare worktree',
    icon: 'folder',
    required: true,
    scope: 'development',
  },
  choose_project: {
    label: 'Choose project',
    icon: 'folder',
    required: true,
    deferred: true,
    scope: 'development',
  },
  run: {
    label: 'Runs',
    icon: 'agent',
    required: true,
    deferred: true,
    standaloneActions: ['start'],
  },
  council: {
    label: 'Councils',
    icon: 'agent',
    required: true,
    deferred: true,
    standaloneActions: ['propose', 'start'],
    actions: { propose: {}, start: {}, status: {}, stop: {} },
  },
  choose_workflow: {
    label: 'Choose workflow',
    icon: 'flag',
    required: true,
    deferred: true,
    scope: 'development',
  },
  delegate: { label: 'Delegate to agent', icon: 'agent', batch: 'agent' },
  start_chat: { attachment: true, mcp: 'automation' },
  create_artifact: { attachment: true },
  web_search: {
    label: 'Search',
    kind: 'web',
    icon: 'search',
    batch: 'search',
    readOnly: true,
    mcp: 'read',
  },
  web_fetch: {
    label: 'Fetch',
    kind: 'web',
    icon: 'globe',
    batch: 'page',
    readOnly: true,
    mcp: 'read',
  },
  generate_image: {
    label: 'Generate image',
    kind: 'web',
    icon: 'image',
    batch: 'image',
    deferred: true,
  },
  tool_search: { label: 'Search tools', kind: 'file', icon: 'search', required: true },
  codemode: { label: 'Run a script' },
  screen_list: {
    label: 'List screens',
    icon: 'globe',
    kind: 'web',
    batch: 'browser',
    deferred: true,
    readOnly: true,
    mcp: 'read',
  },
  screen_snapshot: {
    label: 'Inspect browser page',
    icon: 'globe',
    kind: 'web',
    batch: 'browser',
    deferred: true,
    readOnly: true,
    mcp: 'read',
  },
  screen_screenshot: {
    label: 'Take screenshot',
    icon: 'globe',
    kind: 'web',
    batch: 'browser',
    deferred: true,
    readOnly: true,
    mcp: 'read',
  },
  screen_open: {
    label: 'Open browser page',
    icon: 'globe',
    kind: 'web',
    batch: 'browser',
    deferred: true,
    mcp: 'act',
  },
  screen_navigate: {
    label: 'Navigate browser',
    icon: 'globe',
    kind: 'web',
    batch: 'browser',
    deferred: true,
    mcp: 'act',
  },
  screen_click: {
    label: 'Click on screen',
    icon: 'globe',
    kind: 'web',
    batch: 'browser',
    deferred: true,
    mcp: 'act',
  },
  screen_type: {
    label: 'Type on screen',
    icon: 'globe',
    kind: 'web',
    batch: 'browser',
    deferred: true,
    mcp: 'act',
  },
  screen_swipe: {
    label: 'Swipe on device',
    icon: 'globe',
    kind: 'web',
    batch: 'browser',
    deferred: true,
    mcp: 'act',
  },
  screen_press: {
    label: 'Press device button',
    icon: 'globe',
    kind: 'web',
    batch: 'browser',
    deferred: true,
    mcp: 'act',
  },
  screen_boot: {
    label: 'Boot device',
    icon: 'globe',
    kind: 'web',
    batch: 'browser',
    deferred: true,
    mcp: 'act',
  },
  screen_fill_credential: { kind: 'web', batch: 'browser', deferred: true, mcp: 'act' },
  vault: {
    label: 'Vault',
    deferred: true,
    scope: 'personal',
    kind: 'web',
    batch: 'browser',
    actions: {
      logins: { readOnly: true, mcp: 'automation' },
      fill_login: { mcp: 'automation' },
      save_login: { mcp: 'automation' },
    },
  },
  connected_tab: {
    label: 'Connected tab',
    connectedTab: true,
    deferred: true,
    actions: {
      list: { readOnly: true, mcp: 'read' },
      snapshot: { readOnly: true, mcp: 'read' },
      screenshot: { readOnly: true, mcp: 'read' },
      click: { mcp: 'act' },
      fill: { mcp: 'act' },
      scroll: { mcp: 'act' },
      navigate: { mcp: 'act' },
      submit: { mcp: 'act' },
    },
  },
  memory: { mcp: 'act' },
  search_chats: { scope: 'personal', deferred: true, readOnly: true, mcp: 'read' },
  home_assistant: { scope: 'personal', deferred: true, mcp: 'act' },
  google_workspace: { scope: 'personal', deferred: true, mcp: 'act' },
  run_script: { scope: 'personal', deferred: true, mcp: 'automation' },
  voice_note: { scope: 'personal', deferred: true, attachment: true, mcp: 'act' },
  cron: {
    label: 'Crons',
    scope: 'personal',
    deferred: true,
    actions: {
      list: { readOnly: true, mcp: 'automation' },
      save: { mcp: 'automation' },
      run: { mcp: 'automation' },
      delete: { mcp: 'automation' },
    },
  },
  planning_context: { deferred: true, readOnly: true, mcp: 'read' },
  todos: {
    label: 'Todos',
    scope: 'personal',
    deferred: true,
    actions: {
      list: { readOnly: true, mcp: 'read' },
      add: { mcp: 'act' },
      complete: { mcp: 'act' },
    },
  },
  calendar: {
    label: 'Calendar',
    scope: 'personal',
    deferred: true,
    actions: { list: { readOnly: true, mcp: 'read' }, add: { mcp: 'act' } },
  },
} as const satisfies Record<string, ToolMetadata>;

export type ToolName = keyof typeof TOOL_CATALOG;

export const TOOL_NAMES = mirrorKeys(TOOL_CATALOG);

export const toolInfo = (name: string): ToolMetadata | undefined => {
  const found = ownKey(TOOL_CATALOG, name);

  return found && TOOL_CATALOG[found];
};

/**
 * A hidden tool that waits to be loaded is one Visor gives a conversation itself, once it applies,
 * so `tool_search` never loads it and Settings never lists it.
 */
export const offeredByVisor = (name: string) => {
  const info = toolInfo(name);

  return Boolean(info?.hidden && info.deferred);
};

// Saved conversations still hold calls to the tools these names replaced.
export const SAVED_TOOLS = new Map<string, { name: ToolName; action?: string }>([
  ['read_file', { name: 'read' }],
  ['write_file', { name: 'write' }],
  ['edit_file', { name: 'edit' }],
  ['run_command', { name: 'bash' }],
  ['terminal', { name: 'bash' }],
  ['git', { name: 'bash' }],
  ['todo', { name: 'checklist' }],
  ['todo_list', { name: 'todos', action: 'list' }],
  ['todo_add', { name: 'todos', action: 'add' }],
  ['todo_complete', { name: 'todos', action: 'complete' }],
  ['calendar_list', { name: 'calendar', action: 'list' }],
  ['calendar_add', { name: 'calendar', action: 'add' }],
  ['cron_list', { name: 'cron', action: 'list' }],
  ['cron_save', { name: 'cron', action: 'save' }],
  ['cron_run', { name: 'cron', action: 'run' }],
  ['cron_delete', { name: 'cron', action: 'delete' }],
  ...objectKeys(TOOL_CATALOG.connected_tab.actions).map(
    (action) => [`connected_tab_${action}`, { name: 'connected_tab', action }] as const,
  ),
  ['chrome_pages', { name: 'screen_list' }],
  ['chrome_snapshot', { name: 'screen_snapshot' }],
  ['chrome_screenshot', { name: 'screen_screenshot' }],
  ['chrome_open', { name: 'screen_open' }],
  ['chrome_navigate', { name: 'screen_navigate' }],
  ['chrome_click', { name: 'screen_click' }],
  ['chrome_fill', { name: 'screen_type' }],
  ['chrome_fill_credential', { name: 'screen_fill_credential' }],
  ['chrome_fill_login', { name: 'vault', action: 'fill_login' }],
  ['vault_logins', { name: 'vault', action: 'logins' }],
  ['screen_fill_login', { name: 'vault', action: 'fill_login' }],
  ['vault_save_login', { name: 'vault', action: 'save_login' }],
  ['propose_split', { name: 'run', action: 'start' }],
  ['message_run', { name: 'run', action: 'message' }],
  ['carry_on_run', { name: 'run', action: 'continue' }],
  ['move_run', { name: 'run', action: 'move' }],
  ['stop_run', { name: 'run', action: 'stop' }],
  ['propose_council', { name: 'council', action: 'propose' }],
  ['start_council', { name: 'council', action: 'start' }],
  ['council_status', { name: 'council', action: 'status' }],
  ['stop_council', { name: 'council', action: 'stop' }],
]);

export const toolActions = (name: string) => objectKeys(toolInfo(name)?.actions ?? {});

export const callInfo = (name: string, action: unknown): ActionMetadata => {
  const info = toolInfo(name);

  if (!info?.actions) return { readOnly: info?.readOnly, mcp: info?.mcp };

  const own = typeof action === 'string' ? ownKey(info.actions, action) : undefined;

  return (own && info.actions[own]) || {};
};

export const currentToolName = (name: string) => SAVED_TOOLS.get(name)?.name ?? name;

export const toolDisplayInfo = (name: string) => toolInfo(currentToolName(name));

export const toolRegistration = <Name extends ToolName>(name: Name) => ({
  name,
  deferred: toolInfo(name)?.deferred ? (true as const) : undefined,
});

export const toolKind = (name: string): ToolKind =>
  toolDisplayInfo(name)?.kind ?? (name.startsWith('mcp__') ? 'mcp' : 'other');

export const mcpToolParts = (name: string) => {
  const match = /^mcp__([\w-]{1,40}?)__(.+)$/.exec(name);

  return match ? { server: match[1], tool: match[2] } : undefined;
};
