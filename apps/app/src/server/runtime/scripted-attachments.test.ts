import { afterEach, expect, test } from 'bun:test';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import type { TranscriptContext } from '@earendil-works/pi-ai';
import { fauxAssistantMessage, fauxToolCall } from '@earendil-works/pi-ai/providers/faux';
import { MemoryStorage } from '@earendil-works/pi-durable/storage/memory';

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

test('a script cannot make a page, since the chat only shows the ones the model makes itself', async () => {
  const root = await mkdtemp(join(tmpdir(), 'visor-scripted-page-'));
  const { options, faux } = createFixtureModels();

  const page = {
    title: 'Tests per chamber',
    kind: 'html',
    content: '<h1>Tests</h1>',
    inline: true,
  };

  const results: string[] = [];

  faux.setResponses(
    Array.from({ length: 6 }, () => ({ messages }: TranscriptContext) => {
      const last = messages.at(-1);

      if (last?.role !== 'toolResult') {
        const code = `return await tools.create_artifact(${JSON.stringify(page)});`;

        return fauxAssistantMessage(fauxToolCall('codemode', { code }), { stopReason: 'toolUse' });
      }

      results.push(JSON.stringify(last.content));

      return last.toolName === 'codemode'
        ? fauxAssistantMessage(fauxToolCall('create_artifact', page), { stopReason: 'toolUse' })
        : fauxAssistantMessage('It is in the chat.');
    }),
  );

  const app = await openFixtureApplication({
    config: { ...loadConfig({}), database: join(root, 'state.sqlite') },
    storage: new MemoryStorage(),
    modelOptions: options,
  });

  cleanups.push(async () => {
    await app.close();
    await rm(root, { recursive: true, force: true });
  });

  const { key } = await app.chats.createChat({ content: 'Hello.', mode: 'folder' }, FIXTURE_OWNER);

  await settleChat(app, key);

  expect(results).toEqual([
    expect.stringContaining('create_artifact'),
    expect.stringContaining('version 1), shown inline.'),
  ]);

  const { messages } = await app.conversations.snapshot(key);

  expect(messages.filter(({ toolName }) => toolName === 'create_artifact')).not.toBeEmpty();
});
