import { afterEach, expect, it } from 'bun:test';

import { BACKGROUND_CONTEXT } from '@earendil-works/chord/context';
import { LiveDoc } from '@earendil-works/pi-durable';

import { loadConfig } from '~/server/runtime/config.fixture';
import { TRANSCRIPT_PAGE } from '~/server/runtime/snapshot/snapshot-messages';
import { openCountedApplication, seedChats, seedTurns } from '~/server/work-count.fixture';

const cleanups: (() => Promise<void>)[] = [];

afterEach(async () => {
  for (const close of cleanups.splice(0).reverse()) await close();
});

const reply = (text: string) => ({
  role: 'assistant' as const,
  content: [{ type: 'text' as const, text }],
  api: 'anthropic-messages' as const,
  provider: 'fixture',
  model: 'fixture',
  usage: {
    input: 0,
    output: 0,
    cacheRead: 0,
    cacheWrite: 0,
    totalTokens: 0,
    cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 },
  },
  stopReason: 'stop' as const,
  timestamp: 1,
});

const openStreaming = async () => {
  const counted = await openCountedApplication({ config: loadConfig() });

  cleanups.push(counted.close);

  const [key = ''] = await seedChats(counted, 1);

  await seedTurns(counted, key, TRANSCRIPT_PAGE);

  const { app } = counted;
  const id = await app.conversations.conversationId(key);
  const follow = app.conversations.follow(key, id);

  const stream = async (text: string) => {
    await app.harness.commit(async (tx) => {
      (await tx.doc(LiveDoc, id)).generation = { attempt: 1, message: reply(text) };
    }, BACKGROUND_CONTEXT);

    return app.harness.snapshot(LiveDoc, id, BACKGROUND_CONTEXT);
  };

  // oxlint-disable-next-line visor/comments -- Pi Durable creates missing docs on first read
  // The first read stores the documents the conversation has none of yet, which the next one reads.
  await follow(await stream('Checking'));
  await follow(await stream('Checking'));

  return { counted, key, follow, stream };
};

it("streams a reply's text without reading the transcript again", async () => {
  const { counted, key, follow, stream } = await openStreaming();
  const live = await stream('Checking the chamber');
  const { result, work } = await counted.work(() => follow(live));

  expect(work.scans).toBe(0);
  expect(result.partial).toBe('Checking the chamber');
  expect(result).toEqual(await counted.app.conversations.snapshot(key));
});

it('reads the conversation again once more than its reply changes', async () => {
  const { counted, key, follow, stream } = await openStreaming();

  await counted.request('POST', `/api/tickets/${key}/todos`, { subject: 'Check the board' });

  const live = await stream('Checking the board');
  const { result, work } = await counted.work(() => follow(live));

  expect(work.scans).toBeGreaterThan(0);
  expect(result.todos?.map(({ subject }) => subject)).toContain('Check the board');
  expect(result).toEqual(await counted.app.conversations.snapshot(key));
});
