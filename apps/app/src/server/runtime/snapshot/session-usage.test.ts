import { expect, it } from 'bun:test';

import { countCacheMisses, sessionUsage } from './session-usage';

const counters = (input: number, cacheRead: number, cacheWrite: number, cost = 0, output = 0) => ({
  input,
  output,
  cacheRead,
  cacheWrite,
  totalTokens: input + output + cacheRead + cacheWrite,
  cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: cost },
});

it('adds up responses, tools and subagents, with each model most expensive first', () => {
  expect(
    sessionUsage([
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
    ]),
  ).toEqual({
    input: 16,
    output: 7,
    cacheRead: 110,
    cacheWrite: 22,
    reasoning: 7,
    cost: 5,
    models: [
      { provider: 'openrouter', modelId: 'openai/gpt', tokens: 6, cost: 3 },
      { provider: 'anthropic', modelId: 'opus', tokens: 148, cost: 1.5 },
    ],
  });
});

it('leaves thinking out when no provider reports it', () => {
  expect(sessionUsage([{ models: {}, tools: {} }])).toEqual({
    input: 0,
    output: 0,
    cacheRead: 0,
    cacheWrite: 0,
    cost: 0,
    models: [],
  });
});

it('counts responses that lost most of the prompt before them, and what they cost', () => {
  expect(
    countCacheMisses([
      // The first response has nothing to read back.
      counters(4, 0, 20_000, 0.1),
      counters(2, 20_000, 500, 0.01),
      // A failed request sent nothing and doesn't break the chain.
      counters(0, 0, 0),
      counters(2, 20_500, 300, 0.01),
      // The cache lapsed.
      counters(2, 0, 21_000, 1),
      counters(2, 21_000, 100, 0.01),
      // Only part of it survived.
      counters(2, 5_000, 16_500, 0.5),
    ]),
  ).toEqual({ count: 2, cost: 1.5 });
});

it('ignores prompts too short for a provider to cache', () => {
  expect(countCacheMisses([counters(900, 0, 0), counters(950, 0, 0)])).toEqual({
    count: 0,
    cost: 0,
  });
});
