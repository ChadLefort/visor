import { expect, it } from 'bun:test';

import { readTurn, turnMessages, turnTools, waitingTool } from './messages';

const details = {
  steps: [
    { type: 'thought', text: 'Thinking' },
    {
      type: 'tool',
      id: 'a',
      title: 'Run ls',
      kind: 'execute',
      status: 'completed',
      output: 'x.txt',
    },
    {
      type: 'tool',
      id: 'b',
      title: 'todo_list',
      kind: 'visor',
      status: 'failed',
      output: 'No list.',
    },
    { type: 'plan', entries: [{ content: 'Fix it', status: 'pending' }] },
  ],
};

it("shows a finished turn's tools and plan as the calls and results a chat reads, without its thoughts", () => {
  const messages = turnMessages(details, 'e1:0');

  expect(
    messages.map(({ role, toolName, toolPhase, error }) => [role, toolName, toolPhase, error]),
  ).toEqual([
    ['tool', 'mcp__antigravity__execute', 'call', undefined],
    ['tool', 'mcp__antigravity__execute', 'result', false],
    ['tool', 'todo_list', 'call', undefined],
    ['tool', 'todo_list', 'result', true],
    ['tool', 'mcp__antigravity__plan', 'call', undefined],
    ['tool', 'mcp__antigravity__plan', 'result', false],
  ]);
  expect(messages[1]?.text).toBe(JSON.stringify([{ type: 'text', text: 'x.txt' }]));
});

it("shows a running turn's steps as live tools, and a waiting question as one the page asks from", () => {
  expect(turnTools(details, 'call').map(({ name }) => name)).toEqual([
    'mcp__antigravity__execute',
    'todo_list',
    'mcp__antigravity__plan',
  ]);

  expect(
    waitingTool({ id: 'q', title: 'Run ls', options: [{ id: 'allow', label: 'Allow' }] }),
  ).toMatchObject({
    id: 'q',
    name: 'permission',
  });
});

it('reads nothing from details that are not a turn', () => {
  expect(readTurn({ patch: 'x' })).toBeUndefined();
  expect(turnMessages(undefined, 'e')).toEqual([]);
});
