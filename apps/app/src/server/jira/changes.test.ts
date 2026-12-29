import { expect, test } from 'bun:test';

import type { JiraView } from './board-reads';
import { makeJiraChange, parseJiraChange } from './changes';
import type { JiraChange } from './changes';

test.each<[string, JiraChange]>([
  ['Move PROJ-1 to In Review', { kind: 'move', key: 'PROJ-1', to: 'In Review' }],
  [
    'Comment on PROJ-1: Uses `beforeLoad`.\n\n- $HOME stays: "as is"',
    { kind: 'comment', key: 'PROJ-1', body: 'Uses `beforeLoad`.\n\n- $HOME stays: "as is"' },
  ],
  ['Assign PROJ-1 to me', { kind: 'assign', key: 'PROJ-1', to: 'me' }],
  ['Unassign PROJ-1', { kind: 'assign', key: 'PROJ-1', to: null }],
  ['Rename PROJ-1 to Blank page', { kind: 'rename', key: 'PROJ-1', summary: 'Blank page' }],
  ['Describe PROJ-1: One\nTwo', { kind: 'describe', key: 'PROJ-1', body: 'One\nTwo' }],
  [
    'Create Bug in PROJ: Blank page: again\n\nReload fixes it.\nMostly.',
    {
      kind: 'create',
      type: 'Bug',
      project: 'PROJ',
      summary: 'Blank page: again',
      body: 'Reload fixes it.\nMostly.',
    },
  ],
  [
    'Create Sub-task under PROJ-1: Write the test',
    {
      kind: 'create',
      type: 'Sub-task',
      project: 'PROJ',
      parent: 'PROJ-1',
      summary: 'Write the test',
    },
  ],
])('reads %j', (text, change) => {
  expect(parseJiraChange(text)).toEqual(change);
});

test.each([
  'jira issue move PROJ-1 Done',
  'Delete PROJ-1',
  'Move PROJ-1 to Done\nMove PROJ-2 to Done',
  'Move PROJ-1 to Done\n\nand comment on it',
  'Assign PROJ-1 to me\nUnassign PROJ-2',
  'Comment on PROJ-1:',
  'Please move PROJ-1 to Done',
])('refuses %j, and says how to write one', (text) => {
  expect(() => parseJiraChange(text)).toThrow('`Move KEY to STATUS`');
});

const people = [
  { accountId: 'a', name: 'Chell Johnson' },
  { accountId: 'b', name: 'Chell Smith' },
];

const jira = (calls: unknown[]) =>
  ({
    issue: async () => ({ viewer: 'me-id' }),
    transitions: async () => [{ id: '31', name: 'Send', status: 'In Review' }],
    transition: async (key: string, id: string) => void calls.push([key, id]),
    users: async (_key: string, query: string) =>
      people.filter(({ name }) => name.toLowerCase().includes(query.toLowerCase())),
    assign: async (key: string, id: string | null) => void calls.push([key, id]),
    describe: async (key: string, input: object) => void calls.push([key, input]),
    comment: async (key: string, body: string) => void calls.push([key, 'comment', body]),
    rename: async (key: string, summary: string) => void calls.push([key, 'rename', summary]),
    create: async (input: object) => {
      calls.push(input);

      return 'PROJ-9';
    },
  }) as unknown as JiraView;

test('each change reaches Jira as the owner read it', async () => {
  const calls: unknown[] = [];
  const make = (text: string) => makeJiraChange(jira(calls), parseJiraChange(text));

  expect(await make('Move PROJ-1 to in review')).toBe('PROJ-1 is now In Review.');
  expect(await make('Assign PROJ-1 to me')).toBe('PROJ-1 is assigned to you now.');
  expect(await make('Assign PROJ-1 to chell smith')).toBe('PROJ-1 is assigned to Chell Smith now.');
  expect(await make('Describe PROJ-1: After')).toBe('PROJ-1 has the new description.');
  expect(await make('Create Bug in PROJ: Blank page')).toBe('Jira made PROJ-9.');
  await make('Comment on PROJ-1: Fixed');
  await make('Rename PROJ-1 to Blank page');
  expect(calls).toEqual([
    ['PROJ-1', '31'],
    ['PROJ-1', 'me-id'],
    ['PROJ-1', 'b'],
    ['PROJ-1', { body: 'After' }],
    { type: 'Bug', project: 'PROJ', summary: 'Blank page' },
    ['PROJ-1', 'comment', 'Fixed'],
    ['PROJ-1', 'rename', 'Blank page'],
  ]);
});

test('a name that fits two people or nobody assigns no one', async () => {
  const calls: unknown[] = [];
  const make = (text: string) => makeJiraChange(jira(calls), parseJiraChange(text));

  await expect(make('Assign PROJ-1 to Chell')).rejects.toThrow('Chell Johnson, Chell Smith');
  await expect(make('Assign PROJ-1 to Wheatley')).rejects.toThrow('nobody called Wheatley');
  await expect(make('Move PROJ-1 to Done')).rejects.toThrow('It can move to: In Review.');
  expect(calls).toEqual([]);
});
