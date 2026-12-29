import * as z from 'zod/mini';

import { mirrorKeys, objectKeys, ownKey } from '../object-keys';

export const MCP_TIERS = ['read', 'act', 'automation'] as const;

export type McpTier = (typeof MCP_TIERS)[number];

export type ToolKind = 'command' | 'file' | 'edit' | 'web' | 'mcp' | 'other';

export type ActionMetadata = { label?: string; readOnly?: boolean; mcp?: McpTier };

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
  attachmentActions?: readonly string[];
  hidden?: boolean;
  hiddenUnless?: string;
  attachment?: boolean;
  /** The least an MCP token's tier must be to get the tool; without one it never leaves Visor. */
  mcp?: McpTier;
  actions?: { readonly [action: string]: ActionMetadata };
};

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
  stage: {
    label: 'Stage report',
    icon: 'flag',
    required: true,
    scope: 'development',
    standaloneActions: ['finish'],
    actions: { finish: {}, return: { label: 'Return to stage' } },
  },
  link: { scope: 'development' },
  comment: { scope: 'development' },
  antigravity: { hidden: true, deferred: true },
  ask: { label: 'Ask a question', icon: 'question', standalone: true, hiddenUnless: 'waiting' },
  nothing_to_add: { hidden: true, required: true, deferred: true },
  checklist: { label: 'Update checklist', icon: 'checklist' },
  tidy_up: { label: 'Tidy up', deferred: true },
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
    standaloneActions: ['propose', 'start', 'apply'],
    actions: {
      propose: { label: 'Propose a council' },
      start: { label: 'Start a council' },
      status: { label: 'Council status' },
      stop: { label: 'Stop a council' },
      apply: { label: 'Apply a council' },
    },
  },
  choose_workflow: {
    label: 'Choose workflow',
    icon: 'flag',
    required: true,
    deferred: true,
    scope: 'development',
  },
  hand_off: {
    label: 'Hand off',
    icon: 'agent',
    batch: 'agent',
    attachmentActions: ['chat'],
    actions: {
      subagent: { label: 'Delegate to agent' },
      chat: { label: 'Start a chat', mcp: 'automation' },
    },
  },
  create_artifact: { attachment: true },
  claude_artifact: {
    label: 'Claude artifact',
    kind: 'web',
    icon: 'globe',
    deferred: true,
  },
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
  screen: {
    label: 'Screen',
    icon: 'globe',
    kind: 'web',
    batch: 'browser',
    deferred: true,
    actions: {
      list: { label: 'List screens', readOnly: true, mcp: 'read' },
      snapshot: { label: 'Inspect browser page', readOnly: true, mcp: 'read' },
      screenshot: { label: 'Take screenshot', readOnly: true, mcp: 'read' },
      open: { label: 'Open browser page', mcp: 'act' },
      navigate: { label: 'Navigate browser', mcp: 'act' },
      click: { label: 'Click on screen', mcp: 'act' },
      type: { label: 'Type on screen', mcp: 'act' },
      choose: { label: 'Choose from a dropdown', mcp: 'act' },
      press: { label: 'Press a key or button', mcp: 'act' },
      hover: { label: 'Point at something', mcp: 'act' },
      swipe: { label: 'Swipe on device', mcp: 'act' },
      boot: { label: 'Boot device', mcp: 'act' },
      fill_credential: { label: 'Fill a credential', mcp: 'act' },
    },
  },
  vault: {
    label: 'Vault',
    deferred: true,
    scope: 'personal',
    kind: 'web',
    batch: 'browser',
    actions: {
      logins: { label: 'List vault logins', readOnly: true, mcp: 'automation' },
      fill_login: { label: 'Fill a login', mcp: 'automation' },
      save_login: { label: 'Save a login', mcp: 'automation' },
    },
  },
  connected_tab: {
    label: 'Connected tab',
    connectedTab: true,
    deferred: true,
    actions: {
      list: { label: 'List connected tabs', readOnly: true, mcp: 'read' },
      snapshot: { label: 'Inspect connected tab', readOnly: true, mcp: 'read' },
      screenshot: { label: 'Screenshot connected tab', readOnly: true, mcp: 'read' },
      click: { label: 'Click in connected tab', mcp: 'act' },
      fill: { label: 'Fill in connected tab', mcp: 'act' },
      scroll: { label: 'Scroll connected tab', mcp: 'act' },
      navigate: { label: 'Navigate connected tab', mcp: 'act' },
      submit: { label: 'Submit in connected tab', mcp: 'act' },
    },
  },
  panes: {
    label: 'Arrange panes',
    deferred: true,
    actions: {
      list: { label: 'List panes', readOnly: true },
      open: { label: 'Open a pane' },
      split: { label: 'Split a pane' },
      focus: { label: 'Focus a pane' },
      close: { label: 'Close a pane' },
      float: { label: 'Float a pane' },
      maximize: { label: 'Maximize a pane' },
      dock: { label: 'Dock a pane' },
    },
  },
  memory: { mcp: 'act' },
  search_chats: { scope: 'personal', deferred: true, readOnly: true, mcp: 'read' },
  chat_answer: {
    label: "Read a chat's answer",
    scope: 'personal',
    deferred: true,
    readOnly: true,
    mcp: 'automation',
  },
  home_assistant: { scope: 'personal', deferred: true, mcp: 'act' },
  google_workspace: { scope: 'personal', deferred: true, mcp: 'act' },
  run_script: { scope: 'personal', deferred: true, mcp: 'automation' },
  voice_note: { scope: 'personal', deferred: true, attachment: true, mcp: 'act' },
  cron: {
    label: 'Crons',
    scope: 'personal',
    deferred: true,
    actions: {
      list: { label: 'List crons', readOnly: true, mcp: 'automation' },
      save: { label: 'Save a cron', mcp: 'automation' },
      run: { label: 'Run a cron', mcp: 'automation' },
      delete: { label: 'Delete a cron', mcp: 'automation' },
    },
  },
  planning_context: { deferred: true, readOnly: true, mcp: 'read' },
  pull_request: {
    label: 'Pull request',
    kind: 'web',
    deferred: true,
    scope: 'development',
    actions: {
      publish: { label: 'Publish pull request' },
      read: { label: 'Read pull request', readOnly: true },
      log: { label: 'Read check log', readOnly: true },
    },
  },
  jira: {
    label: 'Jira',
    kind: 'web',
    deferred: true,
    actions: {
      read: { label: 'Read Jira ticket', readOnly: true },
      search: { label: 'Search Jira', readOnly: true },
      move: { label: 'Move Jira ticket' },
    },
  },
  todos: {
    label: 'Todos',
    scope: 'personal',
    deferred: true,
    actions: {
      list: { label: 'List todos', readOnly: true, mcp: 'read' },
      add: { label: 'Add a todo', mcp: 'act' },
      edit: { label: 'Edit a todo', mcp: 'act' },
      complete: { label: 'Complete a todo', mcp: 'act' },
      reopen: { label: 'Reopen a todo', mcp: 'act' },
      delete: { label: 'Delete a todo', mcp: 'act' },
    },
  },
  calendar: {
    label: 'Calendar',
    scope: 'personal',
    deferred: true,
    actions: {
      list: { label: 'List events', readOnly: true, mcp: 'read' },
      add: { label: 'Add an event', mcp: 'act' },
      edit: { label: 'Edit an event', mcp: 'act' },
      delete: { label: 'Delete an event', mcp: 'act' },
    },
  },
} as const satisfies Record<string, ToolMetadata>;

export type ToolName = keyof typeof TOOL_CATALOG;

export const TOOL_NAMES = mirrorKeys(TOOL_CATALOG);

const FIRST: readonly ToolName[] = [
  TOOL_NAMES.codemode,
  TOOL_NAMES.read,
  TOOL_NAMES.grep,
  TOOL_NAMES.find_files,
  TOOL_NAMES.edit,
  TOOL_NAMES.write,
  TOOL_NAMES.bash,
  TOOL_NAMES.screen,
  TOOL_NAMES.web_search,
  TOOL_NAMES.web_fetch,
  TOOL_NAMES.create_artifact,
  TOOL_NAMES.memory,
  TOOL_NAMES.prepare_workspace,
  TOOL_NAMES.stage,
  TOOL_NAMES.link,
  TOOL_NAMES.comment,
  TOOL_NAMES.ask,
  TOOL_NAMES.checklist,
  TOOL_NAMES.hand_off,
];

const LAST: readonly ToolName[] = [TOOL_NAMES.tool_search];

const ORDER: readonly string[] = [
  ...FIRST,
  ...objectKeys(TOOL_CATALOG).filter((name) => !FIRST.includes(name) && !LAST.includes(name)),
];

const RANKS = new Map<string, number>([
  ...ORDER.map((name, index) => [name, index] as const),
  ...LAST.map((name, index) => [name, ORDER.length + 1 + index] as const),
]);

export const byToolOrder = (a: { name: string }, b: { name: string }) =>
  (RANKS.get(a.name) ?? ORDER.length) - (RANKS.get(b.name) ?? ORDER.length);

export const toolInfo = (name: string): ToolMetadata | undefined => {
  const found = ownKey(TOOL_CATALOG, name);

  return found && TOOL_CATALOG[found];
};

export const offeredByVisor = (name: string) => {
  const info = toolInfo(name);

  return Boolean(info?.hidden && info.deferred);
};

export const toolActions = (name: string) => objectKeys(toolInfo(name)?.actions ?? {});

const actionInfo = (info: ToolMetadata, action: unknown): ActionMetadata => {
  const own = info.actions && typeof action === 'string' ? ownKey(info.actions, action) : undefined;

  return (own && info.actions?.[own]) || {};
};

export const callInfo = (
  name: string,
  action: unknown,
): Pick<ActionMetadata, 'readOnly' | 'mcp'> => {
  const info = toolInfo(name);

  if (!info?.actions) return { readOnly: info?.readOnly, mcp: info?.mcp };

  const { readOnly, mcp } = actionInfo(info, action);

  return { readOnly, mcp };
};

export const writesFile = (name: string, args: { readonly [key: string]: unknown }) =>
  name === TOOL_NAMES.screen && args.path !== undefined;

const ArgumentsSchema = z.record(z.string(), z.unknown());

const callArguments = (args: string | undefined) => {
  try {
    return ArgumentsSchema.safeParse(JSON.parse(args ?? '')).data;
  } catch {
    return undefined;
  }
};

export const callAction = (args: string | undefined) => {
  const action = callArguments(args)?.action;

  return typeof action === 'string' ? action : undefined;
};

export const callFlag = (args: string | undefined, flag: string) => {
  const value = callArguments(args)?.[flag];

  return typeof value === 'boolean' ? value : undefined;
};

export const hiddenCall = (name: string, args: string | undefined) => {
  const info = toolInfo(name);

  return Boolean(
    info?.hidden || (info?.hiddenUnless && callFlag(args, info.hiddenUnless) === false),
  );
};

export const callLabel = (name: string, args: string | undefined) => {
  const info = toolInfo(name);

  return info && (actionInfo(info, callAction(args)).label ?? info.label);
};

export const toolRegistration = <Name extends ToolName>(name: Name) => ({
  name,
  deferred: toolInfo(name)?.deferred ? (true as const) : undefined,
  // oxlint-disable-next-line visor/comments -- how Pi Durable records a script's calls
  // A call made in a script has no message of its own, so the chat would never show its card. MCP
  // clients call the way scripts do, so a tool they get stays callable.
  callers: toolInfo(name)?.attachment && !toolInfo(name)?.mcp ? (['model'] as const) : undefined,
});

export const toolKind = (name: string): ToolKind =>
  toolInfo(name)?.kind ?? (name.startsWith('mcp__') ? 'mcp' : 'other');

const MCP_SERVER = String.raw`[\w-]{1,40}`;

export const MCP_SERVER_NAME = new RegExp(`^${MCP_SERVER}$`);

export const MCP_TOOL_NAME = new RegExp(`^mcp__(${MCP_SERVER}?)__(.+)$`);

export const mcpToolParts = (name: string) => {
  const match = MCP_TOOL_NAME.exec(name);

  return match ? { server: match[1], tool: match[2] } : undefined;
};
