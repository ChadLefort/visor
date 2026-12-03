import { expect, it } from 'bun:test';

import { mcpToolParts, TOOL_CATALOG, toolDisplayInfo, toolInfo, toolKind } from './tool-catalog';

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
