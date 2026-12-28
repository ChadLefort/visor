import { expect, it } from 'bun:test';

import type { ToolMetadata } from './tool-catalog';
import {
  byToolOrder,
  callInfo,
  callLabel,
  hiddenCall,
  mcpToolParts,
  TOOL_CATALOG,
  toolActions,
  toolInfo,
  toolRegistration,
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

it('keeps run in every chat, one with no project too', () => {
  const info = toolInfo('run');

  expect(info).toBeDefined();
  expect(info?.scope).toBeUndefined();
});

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
    choose: 'act',
    press: 'act',
    hover: 'act',
    swipe: 'act',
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
  ['ask', '{"waiting":false}', true],
  ['ask', '{"waiting":true}', false],
  ['ask', '{}', false],
  ['ask', '{', false],
])('hides a %s call with %p: %p', (name, args, hidden) => {
  expect(hiddenCall(name, args)).toBe(hidden);
});

it.each(['gone_tool', 'constructor', 'mcp__docs__read_file'])(
  'shows %s, which the catalog lacks, as a plain tool',
  (name) => {
    expect(toolInfo(name)).toBeUndefined();
    expect(callLabel(name, '{"action":"list"}')).toBeUndefined();
    expect(hiddenCall(name, '{"waiting":false}')).toBe(false);
    expect(callInfo(name, 'list')).toEqual({});
  },
);

it('orders code work first, then browser and web, artifacts and memory, workflow, asking and delegating, with tool search last', () => {
  const names = [
    'tool_search',
    'mcp__docs__search',
    'cron',
    'hand_off',
    'checklist',
    'ask',
    'comment',
    'link',
    'stage',
    'prepare_workspace',
    'memory',
    'create_artifact',
    'web_fetch',
    'web_search',
    'screen',
    'bash',
    'write',
    'edit',
    'find_files',
    'grep',
    'read',
    'codemode',
  ];

  expect(
    names
      .map((name) => ({ name }))
      .toSorted(byToolOrder)
      .map(({ name }) => name),
  ).toEqual([
    'codemode',
    'read',
    'grep',
    'find_files',
    'edit',
    'write',
    'bash',
    'screen',
    'web_search',
    'web_fetch',
    'create_artifact',
    'memory',
    'prepare_workspace',
    'stage',
    'link',
    'comment',
    'ask',
    'checklist',
    'hand_off',
    'cron',
    'mcp__docs__search',
    'tool_search',
  ]);
});

it('keeps a tool whose card the chat shows out of scripts, unless MCP clients get it too', () => {
  expect(toolRegistration('create_artifact').callers).toEqual(['model']);
  expect(toolRegistration('voice_note').callers).toBeUndefined();
});
