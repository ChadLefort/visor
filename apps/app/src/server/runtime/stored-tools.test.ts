import { afterEach, expect, it } from 'bun:test';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { BACKGROUND_CONTEXT } from '@earendil-works/chord/context';
import { fauxAssistantMessage } from '@earendil-works/pi-ai/providers/faux';
import { getCurrentTools } from '@earendil-works/pi-ai/utils/transcript';
import { AgentDoc } from '@earendil-works/pi-durable';
import { MemoryStorage } from '@earendil-works/pi-durable/storage/memory';
import { obj } from '@earendil-works/pi-schema';

import { BoardDoc } from '~/server/workflow/documents';

import {
  createFixtureModels,
  FIXTURE_OWNER,
  openFixtureApplication,
  settleChat,
} from './application.fixture';
import { loadConfig } from './config.fixture';

const cleanups: (() => Promise<void>)[] = [];

afterEach(async () => {
  for (const cleanup of cleanups.splice(0).reverse()) await cleanup();
});

const GONE = 'gone_tool';

it('resumes a conversation whose stored transcript and tool lists name a tool Visor lacks', async () => {
  const root = await mkdtemp(join(tmpdir(), 'visor-stored-tools-'));
  const { options, faux } = createFixtureModels();

  const app = await openFixtureApplication({
    config: { ...loadConfig({}), database: join(root, 'profile', 'state.sqlite') },
    storage: new MemoryStorage(),
    modelOptions: options,
  });

  cleanups.push(async () => {
    await app.close();
    await rm(root, { recursive: true, force: true });
  });

  const offered: string[][] = [];

  faux.setResponses([
    fauxAssistantMessage('Hi.'),
    ({ messages }) => {
      offered.push(getCurrentTools(messages).map((tool) => tool.name));

      return fauxAssistantMessage('Still here.');
    },
  ]);

  const { key } = await app.chats.createChat({ content: 'Hello.', mode: 'folder' }, FIXTURE_OWNER);

  await settleChat(app, key);

  const id = (await app.harness.snapshot(BoardDoc, app.root.id, BACKGROUND_CONTEXT))?.tickets[key];
  const conversation = id && (await app.harness.conversation(id, BACKGROUND_CONTEXT));

  if (!conversation) throw new Error(`No conversation for ${key}.`);

  await conversation.commit(async (tx) => {
    await tx.appendEntry(conversation.id, {
      kind: 'fixture.stored-tools',
      model: [
        {
          role: 'system',
          content: '',
          timestamp: 1,
          toolsAdded: [{ name: GONE, description: 'Gone.', parameters: obj({}) }],
        },
        {
          role: 'assistant',
          content: [{ type: 'toolCall', id: 'call-1', name: GONE, arguments: {} }],
          api: 'faux',
          provider: 'faux',
          model: 'faux',
          usage: {
            input: 0,
            output: 0,
            cacheRead: 0,
            cacheWrite: 0,
            totalTokens: 0,
            cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 },
          },
          stopReason: 'toolUse',
          timestamp: 2,
        },
        {
          role: 'toolResult',
          toolCallId: 'call-1',
          toolName: GONE,
          content: [{ type: 'text', text: 'Done.' }],
          isError: false,
          timestamp: 3,
        },
      ],
    });
    (await tx.doc(AgentDoc, conversation.id)).tools = { remove: [GONE, 'older_tool'] };
  }, BACKGROUND_CONTEXT);

  await app.conversations.message(key, 'Again.', 'followUp', 'again');
  await settleChat(app, key);

  const { messages } = await app.conversations.snapshot(key);

  expect(offered).toHaveLength(1);
  expect(offered[0]).not.toContain(GONE);
  expect(offered[0]?.length).toBeGreaterThan(0);
  expect(messages.filter((message) => message.toolName === GONE).map((m) => m.toolPhase)).toEqual([
    'call',
    'result',
  ]);
  expect(messages.at(-1)?.text).toBe('Still here.');
});
