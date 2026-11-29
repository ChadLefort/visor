import { afterEach, expect, test } from 'bun:test';

import { BACKGROUND_CONTEXT as CONTEXT } from '@earendil-works/chord/context';
import { isRetryableAssistantError } from '@earendil-works/pi-ai';
import { createModels } from '@earendil-works/pi-ai/models';
import { fauxAssistantMessage, fauxProvider } from '@earendil-works/pi-ai/providers/faux';
import { createRegistry, Harness, MemoryStorage, ProviderDoc } from '@earendil-works/pi-durable';
import type { Conversation } from '@earendil-works/pi-durable';

import { refusalOf } from '~/server/models/refusal';
import { ItemDoc } from '~/server/workflow/documents';
import type { StoredItem } from '~/server/workflow/documents';

import { createNativeToolsGate } from './native-tools';

const harnesses: Harness[] = [];

afterEach(async () => {
  for (const harness of harnesses.splice(0)) await harness.close(CONTEXT);
});

const open = async (options: { provider?: 'antigravity' | 'openai'; sandboxed?: boolean } = {}) => {
  const gate = createNativeToolsGate();
  const models = createModels();

  const antigravity = fauxProvider({
    provider: 'antigravity',
    models: [{ id: 'gemini-3.8-flash' }],
  });

  const openai = fauxProvider({ provider: 'openai', models: [{ id: 'gpt-6.1-sol' }] });

  antigravity.setResponses([
    () => fauxAssistantMessage('Done.'),
    () => fauxAssistantMessage('Again.'),
    () => fauxAssistantMessage('Summary.'),
  ]);
  openai.setResponses([() => fauxAssistantMessage('Done.')]);
  models.setProvider(antigravity.provider);
  models.setProvider(openai.provider);

  const guarded = gate.models(models);
  const registry = createRegistry();

  registry.install(gate.extension);

  const harness = await Harness.open(new MemoryStorage(), { models: guarded, registry }, CONTEXT);

  harnesses.push(harness);

  const provider = options.provider ?? 'antigravity';
  const modelId = provider === 'antigravity' ? 'gemini-3.8-flash' : 'gpt-6.1-sol';

  const root = await harness.root(CONTEXT, {
    agent: { model: { provider, modelId }, compaction: { keepRecentTokens: 0 } },
  });

  const setSandboxed = (sandboxed: boolean) =>
    root.commit(async (tx) => {
      const doc = await tx.doc(ItemDoc, root.id);

      doc.item = (sandboxed ? { sandboxed: true } : {}) as StoredItem;
    }, CONTEXT);

  if (options.sandboxed) await setSandboxed(true);

  const sessionId = () =>
    root.commit(async (tx) => (await tx.doc(ProviderDoc, root.id)).sessionId, CONTEXT);

  return {
    guarded,
    root,
    setSandboxed,
    sessionId,
    antigravityModel: antigravity.models[0]!,
  };
};

const ask = async (root: Conversation, content: string) =>
  (await root.submit({ type: 'input', content }, CONTEXT)).wait(CONTEXT);

const lastAssistant = async (root: Conversation) => {
  const { items } = await root.entries({ order: 'descending' }, 10, undefined, CONTEXT);

  return items
    .flatMap((entry) => entry.model ?? [])
    .find((message) => message.role === 'assistant');
};

test('a conversation outside the sandbox can use a provider with tools of its own', async () => {
  const { guarded, root, sessionId, antigravityModel } = await open();

  expect((await ask(root, 'Hello.')).status).toBe('done');
  expect(
    await guarded.completeSimple(
      antigravityModel,
      { messages: [{ role: 'user', content: 'Hi', timestamp: 0 }] },
      { sessionId: await sessionId() },
    ),
  ).toMatchObject({ stopReason: 'stop' });
});

test('a sandboxed conversation, a compaction, and a session nothing has recorded are turned away', async () => {
  const walled = await open({ sandboxed: true });

  expect((await ask(walled.root, 'Hello.')).status).toBe('unanswered');
  expect(await lastAssistant(walled.root)).toMatchObject({
    stopReason: 'error',
    errorMessage: expect.stringContaining('outside the sandbox'),
  });

  const compacted = await open();

  expect((await ask(compacted.root, 'First.')).status).toBe('done');
  expect((await ask(compacted.root, 'Second.')).status).toBe('done');
  await compacted.root.compact('Summarize', CONTEXT);
  await compacted.root.waitForIdle(CONTEXT);

  const compactedSession = await compacted.sessionId();

  for (const sessionId of [await walled.sessionId(), compactedSession, 'unknown', undefined]) {
    const message = await compacted.guarded
      .streamSimple(compacted.antigravityModel, { messages: [] }, { sessionId })
      .result();

    expect(message.stopReason).toBe('error');
    expect(message.errorMessage).toContain('outside the sandbox');
    expect(
      await compacted.guarded.completeSimple(
        compacted.antigravityModel,
        { messages: [] },
        { sessionId },
      ),
    ).toMatchObject({ stopReason: 'error' });
  }
});

test('a conversation leaving the sandbox state it had is judged by its latest request', async () => {
  const { root, setSandboxed } = await open();

  expect((await ask(root, 'First.')).status).toBe('done');

  await setSandboxed(true);

  expect((await ask(root, 'Second.')).status).toBe('unanswered');
  expect(await lastAssistant(root)).toMatchObject({
    stopReason: 'error',
    errorMessage: expect.stringContaining('outside the sandbox'),
  });
});

test('every other provider streams as it did, sandboxed or not', async () => {
  const { root } = await open({ provider: 'openai', sandboxed: true });

  expect((await ask(root, 'Hello.')).status).toBe('done');
});

test('the refusal is neither retried nor held against the model', async () => {
  const { guarded, antigravityModel } = await open();

  const message = await guarded
    .streamSimple(antigravityModel, { messages: [] }, { sessionId: 'unknown' })
    .result();

  expect(isRetryableAssistantError(message)).toBe(false);
  expect(refusalOf(message)).toBeUndefined();
});
