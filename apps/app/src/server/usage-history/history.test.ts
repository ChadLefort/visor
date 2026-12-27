import { expect, it } from 'bun:test';

import { providerHistory, usageOverview } from './history';
import type { ChatSpend } from './history';
import type { DayUsage, UsageCounts } from './ledger';

const counts = (cost: number, input = 100, cacheRead = 900): UsageCounts => ({
  cost,
  input,
  output: 50,
  cacheRead,
  cacheWrite: 0,
});

const days = (spent: Record<string, Record<string, UsageCounts>>): DayUsage =>
  new Map(Object.entries(spent).map(([day, models]) => [day, new Map(Object.entries(models))]));

const names = {
  provider: (provider: string) =>
    ({ anthropic: 'Anthropic', 'openai-codex': 'Codex' })[provider] ?? provider,
  model: (_provider: string, modelId: string) =>
    ({ 'claude-opus-5-5': 'Claude Opus 5.5' })[modelId] ?? modelId,
};

const window = { range: '7d' as const, today: '2026-12-18', names };

const chats: ChatSpend[] = [
  {
    key: 'CHAT-1',
    title: 'Fix the login loop',
    project: 'test-chambers',
    days: [
      days({
        '2026-12-18': { 'anthropic/claude-opus-5-5': counts(4) },
        '2026-12-12': { 'anthropic/claude-haiku-5-5': counts(1) },
        '2026-12-10': { 'anthropic/claude-opus-5-5': counts(2) },
      }),
      days({
        '2026-12-17': { 'openai-codex/gpt-5.5-codex': counts(3, 300, 0) },
      }),
    ],
  },
  {
    key: 'CHAT-2',
    title: 'Release notes',
    days: [
      days({
        '2026-12-18': { 'anthropic/claude-opus-5-5': counts(2) },
        '2026-11-01': { 'anthropic/claude-opus-5-5': counts(50) },
      }),
    ],
  },
];

it('sums the range by provider with each day in order, the week before beside it', () => {
  const overview = usageOverview(chats, window);

  expect(overview.days).toEqual([
    '2026-12-12',
    '2026-12-13',
    '2026-12-14',
    '2026-12-15',
    '2026-12-16',
    '2026-12-17',
    '2026-12-18',
  ]);

  expect(overview.totals).toEqual({
    cost: 10,
    outsideCost: 0,
    previousCost: 2,
    tokens: { input: 600, output: 200, cacheRead: 2700, cacheWrite: 0 },
    cacheHitPercent: 82,
    conversations: 2,
  });

  expect(
    overview.providers.map(({ provider, label, spend, dailyCost }) => ({
      provider,
      label,
      cost: spend.cost,
      previousCost: spend.previousCost,
      conversations: spend.conversations,
      dailyCost,
    })),
  ).toEqual([
    {
      provider: 'anthropic',
      label: 'Anthropic',
      cost: 7,
      previousCost: 2,
      conversations: 2,
      dailyCost: [1, 0, 0, 0, 0, 0, 6],
    },
    {
      provider: 'openai-codex',
      label: 'Codex',
      cost: 3,
      previousCost: 0,
      conversations: 1,
      dailyCost: [0, 0, 0, 0, 0, 3, 0],
    },
  ]);

  expect(overview.topModel).toMatchObject({
    name: 'Claude Opus 5.5',
    cost: 6,
    share: 60,
    conversations: 2,
  });
});

it("gives a provider's models, tokens by kind, busiest day and where its spend went", () => {
  const detail = providerHistory(chats, 'anthropic', window);

  expect(detail.totals.cost).toBe(7);
  expect(detail.busiest).toEqual({ day: '2026-12-18', cost: 6 });

  expect(
    detail.models.map(({ modelId, name, cost, share, conversations, cacheHitPercent }) => ({
      modelId,
      name,
      cost,
      share,
      conversations,
      cacheHitPercent,
    })),
  ).toEqual([
    {
      modelId: 'claude-opus-5-5',
      name: 'Claude Opus 5.5',
      cost: 6,
      share: 85.7,
      conversations: 2,
      cacheHitPercent: 90,
    },
    {
      modelId: 'claude-haiku-5-5',
      name: 'claude-haiku-5-5',
      cost: 1,
      share: 14.3,
      conversations: 1,
      cacheHitPercent: 90,
    },
  ]);

  expect(detail.dailyTokens.cacheRead).toEqual([900, 0, 0, 0, 0, 0, 1800]);

  expect(detail.places).toEqual([
    { kind: 'project', name: 'test-chambers', cost: 5 },
    {
      kind: 'conversation',
      name: 'Fix the login loop',
      key: 'CHAT-1',
      cost: 5,
    },
    { kind: 'conversation', name: 'Release notes', key: 'CHAT-2', cost: 2 },
  ]);
});

it('keeps spend from outside Visor in a series of its own, and compares only what Visor spent', () => {
  const outside: ChatSpend = {
    key: 'openai-codex:session',
    title: 'openai-codex:session',
    project: 'test-chambers',
    outside: true,
    days: [
      days({
        '2026-12-18': { 'openai-codex/gpt-5.5-codex': counts(20) },
        '2026-12-10': { 'openai-codex/gpt-5.5-codex': counts(30) },
      }),
    ],
  };

  const overview = usageOverview([...chats, outside], window);

  expect(overview.totals).toMatchObject({ cost: 30, outsideCost: 20, previousCost: 2 });

  expect(overview.series).toEqual([
    {
      provider: 'openai-codex',
      name: 'Codex',
      outside: false,
      dailyCost: [0, 0, 0, 0, 0, 3, 0],
    },
    {
      provider: 'openai-codex',
      name: 'Codex outside Visor',
      outside: true,
      dailyCost: [0, 0, 0, 0, 0, 0, 20],
    },
    {
      provider: 'anthropic',
      name: 'Anthropic',
      outside: false,
      dailyCost: [1, 0, 0, 0, 0, 0, 6],
    },
  ]);

  expect(providerHistory([...chats, outside], 'openai-codex', window).places).toEqual([
    { kind: 'project', name: 'test-chambers', cost: 23 },
    { kind: 'conversation', name: 'Fix the login loop', key: 'CHAT-1', cost: 3 },
  ]);
});

it('says nothing was spent rather than inventing a busiest day or top model', () => {
  const quiet = usageOverview([], window);

  expect(quiet.topModel).toBeUndefined();
  expect(quiet.totals).toEqual({
    cost: 0,
    outsideCost: 0,
    previousCost: 0,
    tokens: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 },
    conversations: 0,
  });

  expect(providerHistory(chats, 'xai', window)).toMatchObject({
    models: [],
    places: [],
  });
  expect(providerHistory(chats, 'xai', window).busiest).toBeUndefined();
});
