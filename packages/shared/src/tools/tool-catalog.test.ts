import { expect, it } from 'bun:test';

import type { ToolMetadata } from './tool-catalog';
import {
  callInfo,
  hiddenCall,
  mcpToolParts,
  SAVED_TOOLS,
  TOOL_CATALOG,
  toolActions,
  toolDisplayInfo,
  toolInfo,
  toolKind,
} from './tool-catalog';

it.each(['grafana', '_private', '-', '_', '9docs', 'my-server_2', 'a'.repeat(40)])(
  'parses MCP tools from the configured server %s',
  (server) => {
    expect(mcpToolParts(`mcp__${server}__query_loki_logs`)).toEqual({
      server,
      tool: 'query_loki_logs',
    });
  },
);

it.each(['', 'bad name', 'docs.example', 'docs/path', 'café', 'a'.repeat(41)])(
  'rejects MCP tools with an invalid server name %s',
  (server) => {
    expect(mcpToolParts(`mcp__${server}__search`)).toBeUndefined();
  },
);

it('requires the MCP prefix, separator and a nonempty tool name', () => {
  expect(mcpToolParts('grafana__search')).toBeUndefined();
  expect(mcpToolParts('mcp__grafana')).toBeUndefined();
  expect(mcpToolParts('mcp__grafana__')).toBeUndefined();
  expect(mcpToolParts('mcp__grafana__search__all')).toEqual({
    server: 'grafana',
    tool: 'search__all',
  });
});

it.each([
  ['read_file', 'read'],
  ['write_file', 'write'],
  ['edit_file', 'edit'],
  ['run_command', 'bash'],
  ['terminal', 'bash'],
  ['git', 'bash'],
] as const)('shows saved %s calls like %s', (saved, current) => {
  expect(toolDisplayInfo(saved)).toBe(TOOL_CATALOG[current]);
  expect(toolKind(saved)).toBe(TOOL_CATALOG[current].kind);
});

it('leaves unknown and inherited names out of the display aliases', () => {
  expect(toolDisplayInfo('constructor')).toBeUndefined();
  expect(toolDisplayInfo('mcp__docs__read_file')).toBeUndefined();
});

it('keeps run in every chat, one with no project too', () => {
  const info = toolInfo('run');

  expect(info).toBeDefined();
  expect(info?.scope).toBeUndefined();
});

it.each(['propose_split', 'message_run', 'carry_on_run', 'move_run', 'stop_run'])(
  'shows saved %s calls like run',
  (saved) => {
    expect(toolDisplayInfo(saved)).toBe(TOOL_CATALOG.run);
  },
);

it('leaves read-only and the MCP tier of an action tool to each action alone', () => {
  const tools: [string, ToolMetadata][] = Object.entries(TOOL_CATALOG);

  for (const [name, info] of tools.filter(([, each]) => each.actions)) {
    expect(info.readOnly, name).toBeUndefined();
    expect(info.mcp, name).toBeUndefined();
  }
});

it.each([['list'], ['LIST'], ['constructor'], [undefined], [['list']]])(
  'holds a todos call with action %p to what its own action allows, and nothing for an unknown one',
  (action) => {
    expect(callInfo('todos', action)).toEqual(
      action === 'list' ? { readOnly: true, mcp: 'read' } : {},
    );
  },
);

it('reads a plain tool from its own flags whatever the action', () => {
  expect(callInfo('web_search', 'anything')).toEqual({ readOnly: true, mcp: 'read' });
  expect(callInfo('bash', undefined)).toEqual({});
});

it('points every saved name at a tool, and at one of its actions when it has them', () => {
  for (const [saved, { name, action }] of SAVED_TOOLS) {
    expect(toolInfo(saved), saved).toBeUndefined();

    const actions = toolActions(name);

    expect(actions.length ? actions.includes(action ?? '') : true, saved).toBe(true);
  }
});

const ACTION_TIERS = {
  cron: { list: 'automation', save: 'automation', run: 'automation', delete: 'automation' },
  screen: {
    list: 'read',
    snapshot: 'read',
    screenshot: 'read',
    open: 'act',
    navigate: 'act',
    click: 'act',
    type: 'act',
    swipe: 'act',
    press: 'act',
    boot: 'act',
    fill_credential: 'act',
  },
  connected_tab: {
    list: 'read',
    snapshot: 'read',
    screenshot: 'read',
    click: 'act',
    fill: 'act',
    scroll: 'act',
    navigate: 'act',
    submit: 'act',
  },
  vault: { logins: 'automation', fill_login: 'automation', save_login: 'automation' },
} as const;

const READ_ONLY = new Set([
  'cron.list',
  'screen.list',
  'screen.snapshot',
  'screen.screenshot',
  'connected_tab.list',
  'connected_tab.snapshot',
  'connected_tab.screenshot',
  'vault.logins',
]);

it('keeps each action of the merged tools at its MCP tier, reading only where it reads', () => {
  for (const [name, tiers] of Object.entries(ACTION_TIERS)) {
    expect(toolActions(name)).toEqual(Object.keys(tiers));

    for (const [action, mcp] of Object.entries(tiers)) {
      const readOnly = READ_ONLY.has(`${name}.${action}`) || undefined;

      expect([name, action, callInfo(name, action)]).toEqual([name, action, { readOnly, mcp }]);
    }
  }
});

it.each([
  ['suggest_replies', undefined, true],
  ['ask_question', undefined, false],
  ['ask', '{"waiting":false}', true],
  ['ask', '{"waiting":true}', false],
  ['ask', '{}', false],
  ['ask', '{', false],
])('hides a %s call with %p: %p', (name, args, hidden) => {
  expect(hiddenCall(name, args)).toBe(hidden);
});
