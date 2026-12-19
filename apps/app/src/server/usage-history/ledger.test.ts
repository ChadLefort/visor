import { expect, it } from 'bun:test';

import type { ConversationId, EntryId, EntryRecord } from '@earendil-works/pi-durable';

import { createUsageLedger } from './ledger';
import type { EntryScan } from './ledger';

const OWN = 1 as ConversationId;
const PARENT = 2 as ConversationId;

const response = (
  id: number,
  timestamp: string,
  { cost = 1, input = 10, conversationId = OWN, model = 'claude-opus-5-5' } = {},
) =>
  ({
    id: id as EntryId,
    conversationId,
    kind: 'pi.assistant',
    model: [
      {
        role: 'assistant',
        provider: 'anthropic',
        model,
        timestamp: Date.parse(timestamp),
        usage: {
          input,
          output: 2,
          cacheRead: 30,
          cacheWrite: 4,
          totalTokens: input + 36,
          cost: {
            input: 0,
            output: 0,
            cacheRead: 0,
            cacheWrite: 0,
            total: cost,
          },
        },
      },
    ],
  }) as unknown as EntryRecord;

const silent = (id: number, timestamp: string) => {
  const entry = response(id, timestamp);

  return {
    ...entry,
    model: entry.model?.map((message) => ({
      ...message,
      usage: {
        input: 0,
        output: 0,
        cacheRead: 0,
        cacheWrite: 0,
        totalTokens: 0,
        cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 },
      },
    })),
  } as unknown as EntryRecord;
};

const history = (entries: EntryRecord[]) => {
  const reads: (EntryId | undefined)[] = [];

  const scan: EntryScan = async (minEntryId) => {
    reads.push(minEntryId);

    return {
      items: entries.filter((entry) => minEntryId === undefined || entry.id >= minEntryId),
    };
  };

  return { entries, reads, scan };
};

const dayTotals = (days: Awaited<ReturnType<ReturnType<typeof createUsageLedger>>>) =>
  Object.fromEntries([...days].map(([day, models]) => [day, Object.fromEntries(models)]));

it("sums each response into its day on the machine's clock, by provider and model", async () => {
  const ledger = createUsageLedger();

  const { scan } = history([
    response(1, '2026-12-17T23:30:00.000Z'),
    response(2, '2026-12-18T01:00:00.000Z', {
      cost: 2,
      model: 'claude-haiku-5-5',
    }),
    response(3, '2026-12-18T09:00:00.000Z', { cost: 0.5 }),
  ]);

  expect(dayTotals(await ledger(scan, OWN, 'America/New_York'))).toEqual({
    '2026-12-17': {
      'anthropic/claude-opus-5-5': {
        cost: 1,
        input: 10,
        output: 2,
        cacheRead: 30,
        cacheWrite: 4,
      },
      'anthropic/claude-haiku-5-5': {
        cost: 2,
        input: 10,
        output: 2,
        cacheRead: 30,
        cacheWrite: 4,
      },
    },
    '2026-12-18': {
      'anthropic/claude-opus-5-5': {
        cost: 0.5,
        input: 10,
        output: 2,
        cacheRead: 30,
        cacheWrite: 4,
      },
    },
  });
});

it('reads only what came after the last read, and counts it once', async () => {
  const ledger = createUsageLedger();
  const chat = history([response(1, '2026-12-18T12:00:00.000Z')]);

  await ledger(chat.scan, OWN, 'UTC');
  chat.entries.push(response(2, '2026-12-18T13:00:00.000Z', { cost: 3 }));

  const days = await ledger(chat.scan, OWN, 'UTC');

  expect(chat.reads).toEqual([undefined, 1 as EntryId]);
  expect(days.get('2026-12-18')?.get('anthropic/claude-opus-5-5')?.cost).toBe(4);
});

it("leaves a fork's inherited responses to its parent, and silent ones out", async () => {
  const ledger = createUsageLedger();

  const { scan } = history([
    response(1, '2026-12-18T12:00:00.000Z', {
      conversationId: PARENT,
      cost: 9,
    }),
    silent(2, '2026-12-18T13:00:00.000Z'),
    response(3, '2026-12-18T14:00:00.000Z'),
  ]);

  expect(dayTotals(await ledger(scan, OWN, 'UTC'))).toEqual({
    '2026-12-18': {
      'anthropic/claude-opus-5-5': {
        cost: 1,
        input: 10,
        output: 2,
        cacheRead: 30,
        cacheWrite: 4,
      },
    },
  });
});

it('counts afresh when the clock moves to another zone', async () => {
  const ledger = createUsageLedger();
  const { scan } = history([response(1, '2026-12-18T02:00:00.000Z')]);

  await ledger(scan, OWN, 'UTC');

  expect([...(await ledger(scan, OWN, 'America/Los_Angeles')).keys()]).toEqual(['2026-12-17']);
});
