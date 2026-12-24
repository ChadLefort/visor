import { afterEach, expect, test } from 'bun:test';

import { BACKGROUND_CONTEXT as CONTEXT } from '@earendil-works/chord/context';
import { closeOpenAICodexWebSocketSessions } from '@earendil-works/pi-ai/api/openai-codex-responses';
import { openAICodexResponsesApi } from '@earendil-works/pi-ai/api/openai-codex-responses.lazy';
import { createModels, createProvider } from '@earendil-works/pi-ai/models';
import { fauxAssistantMessage, fauxProvider } from '@earendil-works/pi-ai/providers/faux';
import { openaiCodexProvider } from '@earendil-works/pi-ai/providers/openai-codex';
import { createRegistry, MemoryStorage } from '@earendil-works/pi-durable';
import type { Harness } from '@earendil-works/pi-durable';
import * as z from 'zod/mini';

import { compactionSettings } from '~/server/models/compaction/compaction';

import { openHarness } from './harness';

const harnesses: Harness[] = [];
const cleanups: (() => Promise<void>)[] = [];

afterEach(async () => {
  for (const harness of harnesses.splice(0)) await harness.close(CONTEXT);

  for (const cleanup of cleanups.splice(0)) await cleanup();
});

const codexRequest = z.object({
  previous_response_id: z.optional(z.string()),
  input: z.array(z.unknown()),
});

const answer = (number: number) => {
  const item = { type: 'message', id: `msg_${number}`, role: 'assistant' };
  const content = [{ type: 'output_text', text: `Answer ${number}.`, annotations: [] }];
  const response = { id: `resp_${number}`, status: 'completed', output: [] };

  return [
    { type: 'response.created', response },
    { type: 'response.output_item.added', output_index: 0, item: { ...item, content: [] } },
    { type: 'response.output_item.done', output_index: 0, item: { ...item, content } },
    { type: 'response.completed', response },
  ];
};

const chatGptPlan = () => {
  const requests: z.infer<typeof codexRequest>[] = [];

  const server = Bun.serve({
    hostname: '127.0.0.1',
    port: 0,
    fetch: (request, instance) =>
      instance.upgrade(request) ? undefined : new Response(null, { status: 400 }),
    websocket: {
      message(socket, message) {
        requests.push(codexRequest.parse(JSON.parse(String(message))));

        for (const event of answer(requests.length)) socket.send(JSON.stringify(event));
      },
    },
  });

  cleanups.push(async () => {
    closeOpenAICodexWebSocketSessions();
    await server.stop(true);
  });

  const claims = { 'https://api.openai.com/auth': { chatgpt_account_id: 'fixture' } };
  const apiKey = `e30.${btoa(JSON.stringify(claims))}.fixture`;
  const models = createModels();

  models.setProvider(
    createProvider({
      id: 'openai-codex',
      auth: { apiKey: { name: 'Fixture', resolve: async () => ({ auth: { apiKey } }) } },
      models: openaiCodexProvider()
        .getModels()
        .map((model) => ({ ...model, baseUrl: server.url.href })),
      api: openAICodexResponsesApi(),
    }),
  );

  return { models, requests };
};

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

test('a ChatGPT plan model gets only what is new, and everything once the history changed', async () => {
  const { models, requests } = chatGptPlan();

  const { harness, root } = await openHarness(
    new MemoryStorage(),
    models,
    createRegistry(),
    { cacheRetention: () => 'short', compaction: () => compactionSettings(models, true) },
    { setUp: async () => {} },
  );

  harnesses.push(harness);
  await root.configure(
    {
      model: { provider: 'openai-codex', modelId: 'gpt-6-luna' },
      compaction: { keepRecentTokens: 0 },
    },
    CONTEXT,
  );

  const ask = async (content: string) =>
    (await root.submit({ type: 'input', content }, CONTEXT)).wait(CONTEXT);

  await ask('First.');
  await ask('Second.');

  expect(requests).toHaveLength(2);
  expect(requests[1]).toEqual({
    previous_response_id: 'resp_1',
    input: [{ role: 'user', content: [{ type: 'input_text', text: 'Second.' }] }],
  });

  await root.compact(undefined, CONTEXT);
  await root.waitForIdle(CONTEXT);
  await ask('Third.');

  const last = requests.at(-1);

  expect(last?.previous_response_id).toBeUndefined();
  expect(JSON.stringify(last?.input)).toContain('Third.');
  expect(last?.input.length).toBeGreaterThan(1);
});
