import { afterEach, expect, test } from 'bun:test';

import { BACKGROUND_CONTEXT as CONTEXT } from '@earendil-works/chord/context';
import { createModels } from '@earendil-works/pi-ai/models';
import { fauxAssistantMessage, fauxProvider } from '@earendil-works/pi-ai/providers/faux';
import { createRegistry, MemoryStorage } from '@earendil-works/pi-durable';
import type { Harness } from '@earendil-works/pi-durable';

import { compactionSettings } from '~/server/models/compaction/compaction';

import { openHarness } from './harness';

const harnesses: Harness[] = [];

afterEach(async () => {
  for (const harness of harnesses.splice(0)) await harness.close(CONTEXT);
});

const summaryLimit = async (provider: string, modelId: string) => {
  const models = createModels();
  const limits: (number | undefined)[] = [];

  const faux = fauxProvider({
    provider,
    models: [{ id: modelId, contextWindow: 1_000_000, maxTokens: 128_000 }],
  });

  faux.setResponses([
    () => fauxAssistantMessage('First answer.'),
    () => fauxAssistantMessage('Second answer.'),
    (_request, options) => {
      limits.push(options?.maxTokens);

      return fauxAssistantMessage('Summary.');
    },
  ]);
  models.setProvider(faux.provider);

  const { harness, root } = await openHarness(
    new MemoryStorage(),
    models,
    createRegistry(),
    { cacheRetention: () => 'short', compaction: () => compactionSettings(models, true) },
    { setUp: async () => {} },
  );

  harnesses.push(harness);
  await root.configure(
    { model: { provider, modelId }, compaction: { keepRecentTokens: 0 } },
    CONTEXT,
  );

  for (const content of ['First.', 'Second.']) {
    await (await root.submit({ type: 'input', content }, CONTEXT)).wait(CONTEXT);
  }

  await root.compact(undefined, CONTEXT);
  await root.waitForIdle(CONTEXT);

  return limits;
};

test.each(['anthropic', 'claude-code'])(
  '%s Opus 5.6 gets 64k tokens to summarize',
  async (provider) => {
    expect(await summaryLimit(provider, 'claude-opus-5-6')).toEqual([64_000]);
  },
);

test('other models keep the default summary limit', async () => {
  expect(await summaryLimit('anthropic', 'claude-opus-5-5')).toEqual([13_107]);
});
