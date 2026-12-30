import { afterEach, expect, it } from 'bun:test';

import { BACKGROUND_CONTEXT } from '@earendil-works/chord/context';
import { CompactionEntry } from '@earendil-works/pi-durable';
import * as z from 'zod/mini';

import { loadConfig } from '~/server/runtime/config.fixture';
import { createCacheMissCounter } from '~/server/runtime/snapshot/session-usage';
import { TRANSCRIPT_PAGE } from '~/server/runtime/snapshot/snapshot-messages';
import { openCountedApplication, seedChats, seedTurns } from '~/server/work-count.fixture';
import type { CountedApplication } from '~/server/work-count.fixture';

const PageSchema = z.object({ before: z.string() });

const cleanups: (() => Promise<void>)[] = [];

afterEach(async () => {
  for (const close of cleanups.splice(0).reverse()) await close();
});

const openTwoLengths = async () => {
  const counted = await openCountedApplication({ config: loadConfig() });

  cleanups.push(counted.close);

  const [shorter, longer] = await seedChats(counted, 2);

  await seedTurns(counted, shorter, TRANSCRIPT_PAGE * 1.25);
  await seedTurns(counted, longer, TRANSCRIPT_PAGE * 3.75);

  return { counted, shorter, longer };
};

// A conversation's first read stores the documents it has none of yet, and the first read after
// a commit sizes the model's context from the whole transcript. Later reads, like a stream's ticks
// while nothing new is stored, reuse it.
const openSettled = async (counted: CountedApplication, key: string) => {
  await counted.request('GET', `/api/tickets/${key}`);
  await counted.request('GET', `/api/tickets/${key}`);

  return counted.work(() => counted.request('GET', `/api/tickets/${key}`));
};

it('opens a conversation by reading one page of it, however long it is', async () => {
  const { counted, shorter, longer } = await openTwoLengths();
  const short = await openSettled(counted, shorter);
  const long = await openSettled(counted, longer);

  expect(long.result.status).toBe(200);
  expect(long.work.rows).toBe(short.work.rows);
  expect(long.work.reads).toBe(short.work.reads);
  expect(long.work.spawned).toEqual([]);
});

it('reads one more page for Show earlier, not the whole history', async () => {
  const { counted, shorter, longer } = await openTwoLengths();

  const earlier = async (key: string) => {
    const snapshot = await counted.request('GET', `/api/tickets/${key}`);
    const { before } = PageSchema.parse(JSON.parse(snapshot.text));

    return counted.work(() =>
      counted.request('GET', `/api/tickets/${key}/earlier?before=${before}`),
    );
  };

  const short = await earlier(shorter);
  const long = await earlier(longer);

  expect(long.result.status).toBe(200);
  expect(long.work.rows).toBe(short.work.rows);
});

it('reads as much for the eighth page back as for the first', async () => {
  const counted = await openCountedApplication({ config: loadConfig() });

  cleanups.push(counted.close);

  const [key] = await seedChats(counted, 1);

  await seedTurns(counted, key, TRANSCRIPT_PAGE * 5);

  const snapshot = await counted.request('GET', `/api/tickets/${key}`);
  const rows: number[] = [];
  let { before } = PageSchema.parse(JSON.parse(snapshot.text));

  while (rows.length < 8) {
    const { result, work } = await counted.work(() =>
      counted.request('GET', `/api/tickets/${key}/earlier?before=${before}`),
    );

    ({ before } = PageSchema.parse(JSON.parse(result.text)));
    rows.push(work.rows);
  }

  expect(new Set(rows).size).toBe(1);
  expect(rows[0]).toBeLessThanOrEqual(TRANSCRIPT_PAGE + 10);
});

it('takes a message with the same reads however long the conversation is', async () => {
  const { counted, shorter, longer } = await openTwoLengths();

  const send = (key: string) =>
    counted.work(() =>
      counted.request('POST', `/api/tickets/${key}/messages`, {
        content: 'What about the last chamber?',
        requestId: crypto.randomUUID(),
      }),
    );

  const short = await send(shorter);
  const long = await send(longer);

  expect(long.result.status).toBe(202);
  expect(long.work.rows).toBe(short.work.rows);
  expect(long.work.spawned).toEqual([]);
});

it("changes a conversation's model settings without reading its transcript", async () => {
  const { counted, shorter, longer } = await openTwoLengths();

  const change = (key: string) =>
    counted.work(() =>
      counted.request('POST', `/api/tickets/${key}/settings`, {
        provider: 'fixture',
        modelId: 'fixture',
        thinkingLevel: 'low',
      }),
    );

  const short = await change(shorter);
  const long = await change(longer);

  expect(long.result.status).toBe(200);
  expect(long.work.scans).toBe(0);
  expect(long.result.bytes).toBe(short.result.bytes);
});

it('stars a model from a chat without reading its transcript', async () => {
  const { counted, longer } = await openTwoLengths();

  const { result, work } = await counted.work(() =>
    counted.request('POST', `/api/tickets/${longer}/model-favorites`, {
      provider: 'fixture',
      modelId: 'fixture',
      favorite: true,
    }),
  );

  expect(result.status).toBe(200);
  expect(work.scans).toBe(0);
  expect(work.spawned).toEqual([]);
});

const response = (missed: boolean, turn: number) => ({
  role: 'assistant' as const,
  content: [{ type: 'text' as const, text: `Chamber ${turn} is open.` }],
  api: 'openai-responses' as const,
  provider: 'fixture',
  model: 'fixture',
  usage: {
    input: 200,
    output: 50,
    cacheRead: missed ? 0 : 20_000,
    cacheWrite: missed ? 20_000 : 0,
    totalTokens: 20_250,
    cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: missed ? 0.1 : 0.01 },
  },
  stopReason: 'stop' as const,
  timestamp: turn,
});

const seedResponses = async ({ app }: CountedApplication, key: string, count: number) => {
  const id = await app.conversations.conversationId(key);

  await app.harness.commit(async (tx) => {
    for (let turn = 0; turn < count; turn += 1) {
      await tx.appendEntry(id, {
        kind: 'fixture.response',
        model: [response(turn % 3 === 0, turn)],
      });
    }
  }, BACKGROUND_CONTEXT);
};

it('counts cache misses from where it last stopped, as a scan of the whole history would', async () => {
  const { counted, shorter, longer } = await openTwoLengths();
  const { app } = counted;

  const fullScan = async (key: string) => {
    const id = await app.conversations.conversationId(key);

    return app.harness.commit((tx) => createCacheMissCounter()(tx, id), BACKGROUND_CONTEXT);
  };

  const read = async (key: string) => {
    const { result, work } = await counted.work(() =>
      counted.request('GET', `/api/tickets/${key}/cache-misses`),
    );

    expect(result.status).toBe(200);
    expect(JSON.parse(result.text)).toEqual(await fullScan(key));

    return work;
  };

  const readBoth = async () => {
    const short = await read(shorter);
    const long = await read(longer);

    expect(long.rows).toBe(short.rows);
    expect(long.scans).toBe(short.scans);
  };

  await seedResponses(counted, shorter, 30);
  await seedResponses(counted, longer, 90);
  await read(shorter);
  await read(longer);
  expect((await fullScan(longer)).count).toBe(30);

  await seedResponses(counted, shorter, 6);
  await seedResponses(counted, longer, 6);
  await readBoth();

  for (const key of [shorter, longer]) {
    const id = await app.conversations.conversationId(key);

    await app.harness.commit(async (tx) => {
      const head = await tx.latestEntryId(id);

      if (!head) throw new Error(`No entries in ${key}.`);

      await tx.appendEntry(CompactionEntry, id, {
        head,
        data: { reason: 'manual' },
        model: [{ role: 'user', content: 'Summary of the chambers.', timestamp: 1 }],
      });
    }, BACKGROUND_CONTEXT);
    await seedResponses(counted, key, 4);
  }

  await readBoth();

  // Pi Durable never rewrites history: a reset, the nearest it has to a rewind, starts a new
  // context from a new entry.
  for (const key of [shorter, longer]) {
    const id = await app.conversations.conversationId(key);

    await (
      await app.harness.conversation(id, BACKGROUND_CONTEXT)
    )?.reset(undefined, BACKGROUND_CONTEXT);
    await seedResponses(counted, key, 4);
  }

  await readBoth();
});
