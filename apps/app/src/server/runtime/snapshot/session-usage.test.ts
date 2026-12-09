import { expect, it } from 'bun:test';

import { UsageDoc } from '@earendil-works/pi-durable';
import type { ConversationId, Tx, UsageState } from '@earendil-works/pi-durable';

import { createCacheMissCounter, readSessionUsage } from './session-usage';

const counters = (input: number, cacheRead: number, cacheWrite: number, cost = 0, output = 0) => ({
  input,
  output,
  cacheRead,
  cacheWrite,
  totalTokens: input + output + cacheRead + cacheWrite,
  cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: cost },
});

const usageOf = (own: UsageState, ...subagents: UsageState[]) => {
  const states = [own, ...subagents];

  const tx = {
    doc: async (doc: unknown, id: number) =>
      doc === UsageDoc ? states[id] : { agents: {}, retired: subagents.map((_, at) => at + 1) },
  } as unknown as Tx;

  return readSessionUsage(tx, 0 as ConversationId);
};

it('adds up responses, tools and subagents, with each model most expensive first', async () => {
  expect(
    await usageOf(
      {
        models: { 'anthropic/opus': counters(10, 100, 20, 1, 5) },
        tools: { search: counters(1, 0, 0, 0.5) },
      },
      {
        models: {
          'anthropic/opus': counters(1, 10, 2, 0.5),
          'openrouter/openai/gpt': { ...counters(4, 0, 0, 3, 2), reasoning: 7 },
        },
        tools: {},
      },
    ),
  ).toEqual({
    input: 16,
    output: 7,
    cacheRead: 110,
    cacheWrite: 22,
    reasoning: 7,
    cost: 5,
    costLabel: '$5.00',
    cacheHitPercent: 74,
    models: [
      { provider: 'openrouter', modelId: 'openai/gpt', tokens: 6, cost: 3, costLabel: '$3.00' },
      { provider: 'anthropic', modelId: 'opus', tokens: 148, cost: 1.5, costLabel: '$1.50' },
    ],
  });
});

it('leaves thinking and cache hits out until something reports them', async () => {
  expect(await usageOf({ models: {}, tools: {} })).toEqual({
    input: 0,
    output: 0,
    cacheRead: 0,
    cacheWrite: 0,
    cost: 0,
    costLabel: '$0.00',
    models: [],
  });
});

it('keeps cost to the cent without rounding a small spend down to nothing', async () => {
  const label = async (cost: number) =>
    (await usageOf({ models: { 'anthropic/opus': counters(1, 0, 0, cost) }, tools: {} })).costLabel;

  expect(await label(0.004)).toBe('<$0.01');
  expect(await label(1234.5)).toBe('$1,234.50');
});

it('rates the cache by what came back out of everything sent', async () => {
  const usage = await usageOf({ models: { 'anthropic/opus': counters(2, 970, 28) }, tools: {} });

  expect(usage.cacheHitPercent).toBe(97);
});

type Usage = ReturnType<typeof counters>;

const history = (responses: Usage[]) =>
  ({
    doc: async () => ({ agents: {} }),
    scanEntries: async () => ({
      items: responses.map((usage, index) => ({
        id: String(index),
        model: [{ role: 'assistant', usage }],
      })),
    }),
  }) as unknown as Tx;

const countCacheMisses = (responses: Usage[]) =>
  createCacheMissCounter()(history(responses), 1 as ConversationId);

it('counts responses that lost most of the prompt before them, and what they cost', async () => {
  expect(
    await countCacheMisses([
      counters(4, 0, 20_000, 0.1),
      counters(2, 20_000, 500, 0.01),
      counters(0, 0, 0),
      counters(2, 20_500, 300, 0.01),
      counters(2, 0, 21_000, 1),
      counters(2, 21_000, 100, 0.01),
      counters(2, 5000, 16_500, 0.5),
    ]),
  ).toEqual({ count: 2, cost: 1.5, costLabel: '$1.50' });
});

it('ignores prompts too short for a provider to cache', async () => {
  expect(await countCacheMisses([counters(900, 0, 0), counters(950, 0, 0)])).toEqual({
    count: 0,
    cost: 0,
    costLabel: '$0.00',
  });
});
