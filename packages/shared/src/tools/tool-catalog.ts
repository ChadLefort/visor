import { mirrorKeys, ownKey } from '../object-keys';

export const MCP_TIERS = ['read', 'act', 'automation'] as const;

export type McpTier = (typeof MCP_TIERS)[number];

export type ToolKind = 'command' | 'file' | 'edit' | 'web' | 'mcp' | 'other';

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
  hidden?: boolean;
  attachment?: boolean;
  /** The least an MCP token's tier must be to get the tool; without one it never leaves Visor. */
  mcp?: McpTier;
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
  propose_split: {
    label: 'Propose a split',
    icon: 'agent',
    required: true,
    deferred: true,
    standalone: true,
  },
  propose_council: {
    label: 'Propose a council',
    icon: 'agent',
    required: true,
    deferred: true,
    standalone: true,
  },
  start_council: {
    label: 'Start a council',
    icon: 'agent',
    required: true,
    deferred: true,
    standalone: true,
  },
  council_status: { label: 'Council status', icon: 'agent', required: true, deferred: true },
  stop_council: { label: 'Stop a council', icon: 'agent', required: true, deferred: true },
  message_run: {
    label: 'Message a run',
    icon: 'agent',
    required: true,
    deferred: true,
  },
  move_run: {
    label: 'Move a run',
    icon: 'agent',
    required: true,
    deferred: true,
  },
  carry_on_run: {
    label: 'Carry on a run',
    icon: 'agent',
    required: true,
    deferred: true,
  },
  stop_run: {
    label: 'Stop a run',
    icon: 'agent',
    required: true,
    deferred: true,
  },
  choose_workflow: {
    label: 'Choose workflow',
    icon: 'flag',
    required: true,
    deferred: true,
    scope: 'development',
  },
  list_agents: { label: 'List agents', icon: 'agent' },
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
  vault_logins: { deferred: true, scope: 'personal', readOnly: true, mcp: 'automation' },
  screen_fill_login: {
    deferred: true,
    scope: 'personal',
    kind: 'web',
    batch: 'browser',
    mcp: 'automation',
  },
  vault_save_login: { deferred: true, scope: 'personal', mcp: 'automation' },
  connected_tab_list: { connectedTab: true, deferred: true, readOnly: true, mcp: 'read' },
  connected_tab_snapshot: { connectedTab: true, deferred: true, readOnly: true, mcp: 'read' },
  connected_tab_screenshot: { connectedTab: true, deferred: true, readOnly: true, mcp: 'read' },
  connected_tab_click: { connectedTab: true, deferred: true, mcp: 'act' },
  connected_tab_fill: { connectedTab: true, deferred: true, mcp: 'act' },
  connected_tab_scroll: { connectedTab: true, deferred: true, mcp: 'act' },
  connected_tab_navigate: { connectedTab: true, deferred: true, mcp: 'act' },
  connected_tab_submit: { connectedTab: true, deferred: true, mcp: 'act' },
  memory: { mcp: 'act' },
  search_chats: { scope: 'personal', deferred: true, readOnly: true, mcp: 'read' },
  home_assistant: { scope: 'personal', deferred: true, mcp: 'act' },
  google_workspace: { scope: 'personal', deferred: true, mcp: 'act' },
  run_script: { scope: 'personal', deferred: true, mcp: 'automation' },
  voice_note: { scope: 'personal', deferred: true, attachment: true, mcp: 'act' },
  cron_list: { scope: 'personal', deferred: true, readOnly: true, mcp: 'automation' },
  cron_save: { scope: 'personal', deferred: true, mcp: 'automation' },
  cron_run: { scope: 'personal', deferred: true, mcp: 'automation' },
  cron_delete: { scope: 'personal', deferred: true, mcp: 'automation' },
  planning_context: { deferred: true, readOnly: true, mcp: 'read' },
  todo_list: { scope: 'personal', deferred: true, readOnly: true, mcp: 'read' },
  todo_add: { scope: 'personal', deferred: true, mcp: 'act' },
  todo_complete: { scope: 'personal', deferred: true, mcp: 'act' },
  calendar_list: { scope: 'personal', deferred: true, readOnly: true, mcp: 'read' },
  calendar_add: { scope: 'personal', deferred: true, mcp: 'act' },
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
export const SAVED_TOOL_NAMES = new Map<string, ToolName>([
  ['read_file', 'read'],
  ['write_file', 'write'],
  ['edit_file', 'edit'],
  ['run_command', 'bash'],
  ['terminal', 'bash'],
  ['git', 'bash'],
  ['todo', 'checklist'],
  ['chrome_pages', 'screen_list'],
  ['chrome_snapshot', 'screen_snapshot'],
  ['chrome_screenshot', 'screen_screenshot'],
  ['chrome_open', 'screen_open'],
  ['chrome_navigate', 'screen_navigate'],
  ['chrome_click', 'screen_click'],
  ['chrome_fill', 'screen_type'],
  ['chrome_fill_credential', 'screen_fill_credential'],
  ['chrome_fill_login', 'screen_fill_login'],
]);

export const toolDisplayInfo = (name: string) => toolInfo(SAVED_TOOL_NAMES.get(name) ?? name);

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
