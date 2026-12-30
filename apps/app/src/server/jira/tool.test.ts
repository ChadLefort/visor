import { expect, test } from 'bun:test';

import { BACKGROUND_CONTEXT } from '@earendil-works/chord/context';
import type { ToolExecutionApi } from '@earendil-works/pi-durable';
import { DEFAULT_WORKFLOW } from '@visor/shared/workflow/workflow-config';

import type { StoredItem } from '~/server/workflow/documents';

import type { JiraView } from './board-reads';
import { createJiraToolExtension } from './tool';

const TICKET = {
  key: 'PROJ-1',
  kind: 'coding',
  source: 'jira',
  stage: 'publish',
  status: 'running',
};

const CHAT = { key: 'chat-1', kind: 'chat', source: 'local', linkedTicket: { key: 'PROJ-1' } };

const run = async (item: object, args: object, child = false) => {
  const moved: string[][] = [];

  const jira = {
    issue: async (key: string) => ({
      key,
      summary: 'Blank page',
      status: 'Building',
      labels: [],
      subtasks: [],
      comments: [
        { id: '1', author: { accountId: 'a', name: 'Chell' }, body: 'Hi', created: 'now' },
      ],
    }),
    query: async () => [
      { key: 'PROJ-2', summary: 'Other', assignee: { accountId: 'a', name: 'C' } },
    ],
    transitions: async () => [{ id: '31', name: 'Send', status: 'In Review' }],
    transition: async (key: string, id: string) => void moved.push([key, id]),
  } as unknown as JiraView;

  const [tool] =
    createJiraToolExtension({ jira: () => jira, readWorkflows: async () => () => DEFAULT_WORKFLOW })
      .tools ?? [];

  const api = {
    conversationId: child ? 'child' : 'owner',
    snapshot: async (_doc: unknown, id: string) =>
      id === 'child' ? { owner: 'owner' } : { owner: 'owner', item: item as StoredItem },
  } as unknown as ToolExecutionApi;

  const answer = await tool?.execute(args as never, api, BACKGROUND_CONTEXT);

  return { text: JSON.stringify(answer), moved };
};

test('reads this conversation’s own ticket by default, any other by its key, and searches', async () => {
  const own = await run(CHAT, { action: 'read' });

  expect(own.text).toContain('Untrusted text from Jira');
  expect(own.text).toContain('PROJ-1');
  expect((await run(CHAT, { action: 'read', key: 'PROJ-7' })).text).toContain('PROJ-7');
  expect((await run(CHAT, { action: 'search', jql: 'assignee = currentUser()' })).text).toContain(
    'PROJ-2',
  );
  await expect(run(CHAT, { action: 'search' })).rejects.toThrow('search needs `jql`.');
});

test('moves its own ticket when the workflow allows it, and asks about the rest', async () => {
  const move = { action: 'move', to: 'In Review' };

  expect((await run(TICKET, move)).moved).toEqual([['PROJ-1', '31']]);
  expect((await run(CHAT, move)).moved).toEqual([['PROJ-1', '31']]);
  await expect(run({ ...TICKET, stage: 'implement' }, move)).rejects.toThrow(
    'Jira changes wait for Publish',
  );
  await expect(run(CHAT, { ...move, key: 'PROJ-7' })).rejects.toThrow(
    'PROJ-7 isn’t this conversation’s ticket. For any other Jira change, ask the owner',
  );
  await expect(run({ ...CHAT, selfLinked: ['PROJ-1'] }, move)).rejects.toThrow(
    'You linked PROJ-1 yourself',
  );
  await expect(run({ ...CHAT, origin: 'agent' }, move)).rejects.toThrow(
    'An agent started this chat',
  );
  await expect(run(TICKET, move, true)).rejects.toThrow('Only the primary moves tickets');
});

test('a sandboxed chat reaches no Jira', async () => {
  for (const action of ['read', 'search', 'move']) {
    await expect(
      run({ ...CHAT, sandboxed: true }, { action, jql: 'x', to: 'Done' }),
    ).rejects.toThrow('sandboxed');
  }
});
