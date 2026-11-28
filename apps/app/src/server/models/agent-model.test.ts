import { expect, it } from 'bun:test';

import { BACKGROUND_CONTEXT } from '@earendil-works/chord/context';
import { createModels } from '@earendil-works/pi-ai/models';
import { AgentDoc, createRegistry, Harness, MemoryStorage } from '@earendil-works/pi-durable';

import { configureModel } from './agent-model';

const context = BACKGROUND_CONTEXT;

it('gives a conversation the turn tool and no compaction of its own on an Antigravity model, and takes both away on another', async () => {
  const harness = await Harness.open(
    new MemoryStorage(),
    { models: createModels(), registry: createRegistry() },
    context,
  );

  const root = await harness.root(context, {});

  const id = await root.commit(async (tx) => {
    const created = await tx.createConversation({ ownership: { kind: 'ownerless' } });

    await configureModel(tx, created.id, { model: { provider: 'antigravity', modelId: 'gemini' } });

    return created.id;
  }, context);

  const agent = () => harness.snapshot(AgentDoc, id, context);

  expect(await agent()).toMatchObject({
    modelTools: { add: ['antigravity'] },
    compaction: { enabled: false },
  });

  await root.commit(
    (tx) => configureModel(tx, id, { model: { provider: 'openai', modelId: 'gpt' } }),
    context,
  );

  expect(await agent()).toMatchObject({ model: { provider: 'openai' } });
  expect((await agent())?.modelTools).toBeUndefined();
  expect((await agent())?.compaction).toBeUndefined();
});
