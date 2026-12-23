import { afterEach, expect, test } from 'bun:test';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { BACKGROUND_CONTEXT } from '@earendil-works/chord/context';
import { fauxAssistantMessage, fauxToolCall } from '@earendil-works/pi-ai/providers/faux';
import type { ToolExecutionApi } from '@earendil-works/pi-durable';
import { DEFAULT_WORKFLOW } from '@visor/shared/workflow/workflow-config';

import { startChatFor } from '~/server/chats/start-chat-tool';
import {
  createFixtureModels,
  FIXTURE_OWNER,
  openFixtureApplication,
  settleChat,
} from '~/server/runtime/application.fixture';
import { loadConfig } from '~/server/runtime/config.fixture';

import { ParentDoc } from './documents';
import { createHandOffTools } from './hand-off';
import { AgentsDoc } from './subagents/documents';

const cleanup: (() => Promise<void>)[] = [];

afterEach(async () => {
  for (const close of cleanup.splice(0).reverse()) await close();
});

const BRIEF = 'Find why the checkout test is flaky.';

type Transcript = { messages: { role: string; content: unknown }[] };

const said = (message: Transcript['messages'][number] | undefined) => {
  const content = message?.content;

  if (typeof content === 'string') return content;

  return Array.isArray(content)
    ? content
        .flatMap((block: { type?: string; text?: string }) =>
          block.type === 'text' && block.text ? [block.text] : [],
        )
        .join('\n')
    : '';
};

const openApp = async (calls: Record<string, Parameters<typeof fauxToolCall>[1]>) => {
  const root = await mkdtemp(join(tmpdir(), 'visor-hand-off-'));
  const { options, faux } = createFixtureModels();
  const results: string[] = [];

  faux.setResponses(
    Array.from({ length: 20 }, () => (transcript: Transcript) => {
      const last = transcript.messages.at(-1);

      if (last?.role === 'toolResult') {
        results.push(said(last));

        return fauxAssistantMessage('Done.');
      }

      const input = calls[said(last)];

      return input
        ? fauxAssistantMessage(fauxToolCall('hand_off', input, { id: 'call-hand-off' }), {
            stopReason: 'toolUse',
          })
        : fauxAssistantMessage('Noted.');
    }),
  );

  const app = await openFixtureApplication({
    config: { ...loadConfig({}), database: join(root, 'state.sqlite') },
    modelOptions: options,
  });

  cleanup.push(async () => {
    await app.close();
    await rm(root, { recursive: true, force: true });
  });

  return { app, results };
};

test('two hand-offs with the same provider call id start two chats', async () => {
  const { app, results } = await openApp({
    'Split it off.': { action: 'chat', prompt: BRIEF },
    'Split it off again.': { action: 'chat', prompt: BRIEF },
  });

  const chat = await app.chats.createChat({ content: 'Hello.', mode: 'folder' }, FIXTURE_OWNER);

  await settleChat(app, chat.key);

  for (const [index, text] of ['Split it off.', 'Split it off again.'].entries()) {
    await app.conversations.message(chat.key, text, 'followUp', `split-${index}`);
    await settleChat(app, chat.key);
  }

  const started = ((await app.dashboard()).chats ?? []).filter(({ summary }) => summary === BRIEF);

  expect(started).toHaveLength(2);
  expect(results).toHaveLength(2);
  expect(results[1]).not.toBe(results[0]);
});

test('a replay of the same hand-off task asks for its chat by the same key, another task by its own', async () => {
  const { app } = await openApp({});
  const chat = await app.chats.createChat({ content: 'Hello.', mode: 'folder' }, FIXTURE_OWNER);

  await settleChat(app, chat.key);

  const conversationId = await app.conversations.conversationId(chat.key);
  const keys: (string | undefined)[] = [];

  const run = startChatFor({
    start: async (_input, _limits, _model, key) => {
      keys.push(key);

      return chat;
    },
    startOn: undefined,
    readWorkflows: async () => () => DEFAULT_WORKFLOW,
  });

  const task = (taskId: string) =>
    ({
      conversationId,
      taskId,
      callId: '',
      snapshot: app.harness.snapshot.bind(app.harness),
      commit: app.harness.commit.bind(app.harness),
    }) as unknown as ToolExecutionApi;

  await run({ prompt: BRIEF }, task('hand-off-1'), BACKGROUND_CONTEXT);
  await run({ prompt: BRIEF }, task('hand-off-1'), BACKGROUND_CONTEXT);
  await run({ prompt: BRIEF }, task('hand-off-2'), BACKGROUND_CONTEXT);

  expect(keys[0]).toMatch(/^chat-/);
  expect(keys[1]).toBe(keys[0]);
  expect(keys[2]).not.toBe(keys[0]);
});

test.each([
  [{ action: 'subagent', prompt: BRIEF }, 'A subagent needs `role`.'],
  [
    { action: 'subagent', resume: '42', role: 'reviewer', prompt: BRIEF },
    "resumed subagent doesn't take `role`.",
  ],
  [
    { action: 'subagent', resume: '42', agent: 'Reviewer', prompt: BRIEF },
    "resumed subagent doesn't take `agent`.",
  ],
  [
    { action: 'subagent', role: 'investigator', prompt: BRIEF, workspace: 'worktree' },
    "subagent doesn't take `workspace`.",
  ],
  [
    { action: 'chat', prompt: BRIEF, role: 'reviewer', background: true },
    "chat doesn't take `role`, `background`.",
  ],
  [{ action: 'chat', prompt: BRIEF, resume: '42' }, "chat doesn't take `resume`."],
])('a hand-off with arguments its action lacks hears which: %o', async (input, refusal) => {
  const { app, results } = await openApp({ 'Hand it off.': input });

  const chat = await app.chats.createChat(
    { content: 'Hand it off.', mode: 'folder' },
    FIXTURE_OWNER,
  );

  await settleChat(app, chat.key);

  expect(results).toEqual([expect.stringContaining(refusal)]);
  expect((await app.dashboard()).chats ?? []).toHaveLength(1);
});

test("a council's member cannot hand off to a subagent", async () => {
  const { local } = createHandOffTools(
    {} as never,
    async () => {
      throw new Error('started');
    },
    async () => {
      throw new Error('started remote');
    },
    async () => () => DEFAULT_WORKFLOW,
  );

  const api = {
    conversationId: 'child',
    snapshot: async (doc: unknown, id: string) => {
      if (doc === ParentDoc && id === 'child') return { owner: 'parent' };

      if (doc === AgentsDoc && id === 'parent') {
        return { agents: { 'agent-1': { conversationId: 'child', council: 'run-1' } } };
      }

      return undefined;
    },
  } as unknown as ToolExecutionApi;

  await expect(
    local.execute(
      { action: 'subagent', role: 'investigator', prompt: BRIEF },
      api,
      BACKGROUND_CONTEXT,
    ),
  ).rejects.toThrow("council's members");
});
