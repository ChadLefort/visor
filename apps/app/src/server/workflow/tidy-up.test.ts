import { afterEach, expect, test } from 'bun:test';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { BACKGROUND_CONTEXT } from '@earendil-works/chord/context';
import type { TranscriptContext } from '@earendil-works/pi-ai';
import { fauxAssistantMessage, fauxToolCall } from '@earendil-works/pi-ai/providers/faux';
import { MemoryStorage, UsageDoc } from '@earendil-works/pi-durable';

import { createFixtureModels, openFixtureApplication } from '~/server/runtime/application.fixture';
import { loadConfig } from '~/server/runtime/config.fixture';

import { BoardDoc, TodosDoc } from './documents';
import { AgentsDoc } from './subagents/documents';

const OWNER = { id: 'owner', username: 'owner', name: 'Owner' };
const cleanup: (() => Promise<void>)[] = [];

afterEach(async () => {
  for (const close of cleanup.splice(0).reverse()) await close();
});

// The first turn just answers; the second loads tidy_up and tidies. Loading it adds a system
// message after the search's result.
const tidyAgent = (results: string[]) => (transcript: TranscriptContext) => {
  const last = transcript.messages.findLast((message) => message.role !== 'system');

  if (last?.role === 'toolResult' && last.toolName === 'tool_search')
    return fauxAssistantMessage(fauxToolCall('tidy_up', {}), { stopReason: 'toolUse' });

  if (last?.role === 'toolResult') {
    results.push(JSON.stringify(last.content));

    return fauxAssistantMessage('Tidied.');
  }

  return JSON.stringify(last).includes('Tidy up.')
    ? fauxAssistantMessage(fauxToolCall('tool_search', { query: 'tidy up' }), {
        stopReason: 'toolUse',
      })
    : fauxAssistantMessage('Hello.');
};

// Neither has a live task behind it, so both are finished.
const FINISHED_AGENTS = {
  '9001': {
    id: '9001',
    stage: 'research',
    role: 'reviewer',
    assignment: 'Review it.',
    status: 'reported',
  },
  '9002': {
    id: '9002',
    stage: 'research',
    role: 'investigator',
    assignment: 'Look into it.',
    status: 'blocked',
  },
} as const;

test('tidy_up clears done checklist items and finished subagents, and keeps the open ones', async () => {
  const root = await mkdtemp(join(tmpdir(), 'visor-tidy-'));

  const config = {
    ...loadConfig({}),
    jiraProjects: { PROJ: [root] },
    database: join(root, 'state.sqlite'),
  };

  const { options, faux } = createFixtureModels();
  const results: string[] = [];

  faux.setResponses(Array.from({ length: 6 }, () => tidyAgent(results)));

  const app = await openFixtureApplication({
    config,
    storage: new MemoryStorage(),
    modelOptions: options,
  });

  cleanup.push(async () => {
    await app.close();
    await rm(root, { recursive: true, force: true });
  });

  const { key } = await app.chats.createChat({ content: 'Hello.', mode: 'folder' }, OWNER);
  const id = (await app.harness.snapshot(BoardDoc, app.root.id, BACKGROUND_CONTEXT))?.tickets[key];

  if (!id) throw new Error('Missing the chat.');

  const conversation = await app.harness.conversation(id, BACKGROUND_CONTEXT);

  await conversation?.waitForIdle(BACKGROUND_CONTEXT);

  const ownerless = () =>
    app.harness.createConversation({ ownership: { kind: 'ownerless' } }, BACKGROUND_CONTEXT);

  const reviewer = await ownerless();
  const investigator = await ownerless();

  await app.harness.commit(async (tx) => {
    (await tx.doc(TodosDoc, id)).items = [
      { id: 'owner-1', subject: 'Check the footer', status: 'completed' },
      { id: 'tests', subject: 'Write the tests', status: 'pending' },
    ];

    (await tx.doc(AgentsDoc, id)).agents = {
      '9001': { ...FINISHED_AGENTS['9001'], conversationId: reviewer.id },
      '9002': { ...FINISHED_AGENTS['9002'], conversationId: investigator.id },
    };
    (await tx.doc(UsageDoc, reviewer.id)).models['fixture/subagent'] = {
      input: 40,
      output: 2,
      cacheRead: 0,
      cacheWrite: 0,
      totalTokens: 42,
      cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0.5 },
    };
  }, BACKGROUND_CONTEXT);

  await app.conversations.message(key, 'Tidy up.', 'followUp', 'tidy-request-1');
  await conversation?.waitForIdle(BACKGROUND_CONTEXT);

  expect(results.at(-1)).toContain('Cleared 1 completed checklist item and 2 finished subagents.');

  const todos = await app.harness.snapshot(TodosDoc, id, BACKGROUND_CONTEXT);
  const agents = await app.harness.snapshot(AgentsDoc, id, BACKGROUND_CONTEXT);

  expect(todos?.items.map((item) => item.id)).toEqual(['tests']);
  expect(agents?.agents).toEqual({});
  // Their spend is summed once, so a snapshot doesn't read each one's usage again.
  expect(agents).toMatchObject({ retired: [reviewer.id, investigator.id], folded: 2 });

  // The cleared subagents' spend stays in the session's usage.
  expect((await app.conversations.snapshot(key)).usage.models).toContainEqual({
    provider: 'fixture',
    modelId: 'subagent',
    tokens: 42,
    cost: 0.5,
  });

  // The cleared owner-1 stays taken.
  await app.conversations.addTodo(key, 'Check the header');

  const added = await app.harness.snapshot(TodosDoc, id, BACKGROUND_CONTEXT);

  expect(added?.items.map((item) => item.id)).toEqual(['tests', 'owner-2']);
});
