import { expect, it } from 'bun:test';

import { BACKGROUND_CONTEXT } from '@earendil-works/chord/context';
import { createModels } from '@earendil-works/pi-ai/models';
import { openaiProvider } from '@earendil-works/pi-ai/providers/openai';
import { estimateTokens } from '@earendil-works/pi-coding-agent';
import {
  CompactionEntry,
  createRegistry,
  Harness,
  MemoryStorage,
} from '@earendil-works/pi-durable';
import type { ContextView } from '@earendil-works/pi-durable';
import { obj } from '@earendil-works/pi-schema';

import { estimateActiveContext, modelOption, parseAgentSettings, readAgentStatus } from './agent';

it('uses registered model capabilities rather than inventing thinking levels', () => {
  const provider = openaiProvider();
  const plain = provider.getModels().find((model) => model.id === 'gpt-4.1');
  const reasoning = provider.getModels().find((model) => model.id === 'gpt-5');

  if (!plain || !reasoning) throw new Error('Missing pinned catalog fixture.');

  expect(modelOption(plain).thinkingLevels).toEqual(['off']);
  expect(modelOption(plain).contextWindow).toBe(1_047_576);
  expect(modelOption(reasoning).thinkingLevels).toEqual(['minimal', 'low', 'medium', 'high']);
});

it('validates untrusted settings without defaulting malformed values', () => {
  for (const input of [
    null,
    [],
    {},
    { provider: 'sdlc-demo', modelId: 'demo', thinkingLevel: 'turbo' },
    { provider: '', modelId: 'demo', thinkingLevel: 'off' },
    { provider: 'sdlc-demo', modelId: 3, thinkingLevel: 'off' },
  ]) {
    expect(() => parseAgentSettings(input)).toThrow('Provide provider');
  }

  expect(
    parseAgentSettings({ provider: 'sdlc-demo', modelId: 'demo', thinkingLevel: 'off' }),
  ).toEqual({ provider: 'sdlc-demo', modelId: 'demo', thinkingLevel: 'off' });
});

it('estimates public active context across compaction and reset, never cumulative history', async () => {
  const models = createModels();

  const harness = await Harness.open(
    new MemoryStorage(),
    { models, registry: createRegistry() },
    BACKGROUND_CONTEXT,
  );

  try {
    const conversation = await harness.root(BACKGROUND_CONTEXT);

    const kept = await conversation.commit(async (tx) => {
      await tx.appendEntry(conversation.id, {
        kind: 'fixture.old',
        model: [{ role: 'user', content: 'old '.repeat(10_000), timestamp: 1 }],
      });

      return tx.appendEntry(conversation.id, {
        kind: 'fixture.keep',
        model: [{ role: 'user', content: 'recent', timestamp: 2 }],
      });
    }, BACKGROUND_CONTEXT);

    const before = await estimateActiveContext(await conversation.context(BACKGROUND_CONTEXT));

    await conversation.commit(
      (tx) =>
        tx.appendEntry(CompactionEntry, conversation.id, {
          head: kept.id,
          data: { reason: 'manual' },
          model: [{ role: 'user', content: 'summary', timestamp: 3 }],
        }),
      BACKGROUND_CONTEXT,
    );

    const compacted = await estimateActiveContext(await conversation.context(BACKGROUND_CONTEXT));

    expect(before).toBeGreaterThan(10_000);
    expect(compacted).toBeLessThan(30);
    await conversation.reset(undefined, BACKGROUND_CONTEXT);
    expect(await estimateActiveContext(await conversation.context(BACKGROUND_CONTEXT))).toBe(0);

    const status = await conversation.commit(
      (tx) => readAgentStatus(tx, conversation.id, models, 0),
      BACKGROUND_CONTEXT,
    );

    expect(status.model.contextWindow).toBeNull();
    expect(status.model.thinkingLevels).toEqual([]);
    expect(status.thinkingLevel).toBe('off');
    expect(status.context.tokens).toBe(0);
    expect(status.context.window).toBeNull();
    expect(status.quota.reason).toContain('Pi model-runtime integration');
  } finally {
    await harness.close(BACKGROUND_CONTEXT);
  }
});

it('replays prompt and tool changes instead of counting obsolete definitions', async () => {
  const tool = { name: 'probe', description: 'Read-only fixture', parameters: obj({}) };

  const view = {
    head: undefined,
    entries: [],
    contributions: [],
    messages: [
      {
        role: 'system' as const,
        content: '',
        timestamp: 1,
        sections: { instructions: 'old'.repeat(1000) },
        toolsAdded: [tool],
      },
      {
        role: 'system' as const,
        content: '',
        timestamp: 2,
        sections: { instructions: 'current' },
        toolsRemoved: [{ name: 'probe' }],
      },
    ],
  };

  expect(await estimateActiveContext(view)).toBe(Math.ceil('current'.length / 4));
  expect(await estimateActiveContext({ ...view, messages: [view.messages[0]] })).toBeGreaterThan(
    750,
  );
});

const usage = (total: number) => ({
  input: total,
  output: 0,
  cacheRead: 0,
  cacheWrite: 0,
  totalTokens: total,
  cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 },
});

const reply = (total: number, stopReason: 'stop' | 'aborted' = 'stop') => ({
  role: 'assistant' as const,
  content: [{ type: 'text' as const, text: 'done' }],
  api: 'openai-responses' as const,
  provider: 'openai',
  model: 'gpt-5',
  usage: usage(total),
  stopReason,
  timestamp: 2,
});

const screenshot = {
  role: 'user' as const,
  timestamp: 3,
  content: [{ type: 'image' as const, data: 'not-a-token-count', mimeType: 'image/png' }],
};

const entry = (id: number, rest: object = {}) =>
  ({
    id,
    conversationId: 1,
    kind: 'fixture',
    ...rest,
  }) as unknown as ContextView['entries'][number];

it('estimates images instead of giving up, like plain Pi', async () => {
  expect(
    await estimateActiveContext({
      head: undefined,
      entries: [],
      contributions: [],
      messages: [screenshot],
    }),
  ).toBe(estimateTokens(screenshot));
});

it("counts from the provider's latest report, adding what came after it", async () => {
  const view = {
    head: undefined,
    entries: [entry(1), entry(2)],
    contributions: [[reply(150_000)], [screenshot]],
    messages: [reply(150_000), screenshot],
  };

  expect(await estimateActiveContext(view)).toBe(150_000 + estimateTokens(screenshot));

  // An aborted reply reports nothing useful, so the one before it counts.
  expect(
    await estimateActiveContext({
      ...view,
      contributions: [[reply(150_000)], [reply(9, 'aborted')]],
    }),
  ).toBe(150_000 + estimateTokens(reply(9, 'aborted')));
});

it('ignores a report from before the latest compaction, which still counts what it took out', async () => {
  const summary = { role: 'user' as const, content: 'summary', timestamp: 4 };

  const view = {
    head: entry(5),
    entries: [entry(5), entry(2)],
    contributions: [[summary], [reply(150_000)]],
    messages: [summary, reply(150_000)],
  };

  expect(await estimateActiveContext(view)).toBe(
    estimateTokens(summary) + estimateTokens(reply(150_000)),
  );
});
