import { afterEach, expect, test } from 'bun:test';

import { BACKGROUND_CONTEXT as CONTEXT } from '@earendil-works/chord/context';
import { createModels } from '@earendil-works/pi-ai/models';
import {
  fauxAssistantMessage,
  fauxProvider,
  fauxToolCall,
} from '@earendil-works/pi-ai/providers/faux';
import {
  CompactionEntry,
  createRegistry,
  defineExtension,
  defineTool,
  Harness,
  hook,
  MemoryStorage,
  ToolResultEntry,
  ToolTask,
  UserEntry,
} from '@earendil-works/pi-durable';
import type { Conversation } from '@earendil-works/pi-durable';
import { bool, obj, opt } from '@earendil-works/pi-schema';

import { BLOCK_LIMIT, repeatedBlocksHook, startsTurn } from './repeated-blocks';

const harnesses: Harness[] = [];

afterEach(async () => {
  for (const harness of harnesses.splice(0)) await harness.close(CONTEXT);
});

const poke = defineTool({
  name: 'poke',
  description: 'Pokes.',
  parameters: obj({ allow: opt(bool()) }),
  execute: async () => ({ output: [{ type: 'text', text: 'Poked.' }] }),
});

// Refuses every poke not marked allowed, like a guard the model keeps running into.
const refuse = hook(ToolTask, {
  beforeTool: (call) => (call.arguments.allow === true ? undefined : { block: 'Not now.' }),
});

const call = (allow = false) =>
  fauxAssistantMessage(fauxToolCall('poke', { allow }), { stopReason: 'toolUse' });

// Answers each request with the next step of `script`, counting the requests.
const open = async (script: (ReturnType<typeof call> | undefined)[]) => {
  const faux = fauxProvider({ provider: 'fixture', models: [{ id: 'fixture' }] });
  const models = createModels();
  const requests = { count: 0 };

  faux.setResponses(
    Array.from({ length: 20 }, () => () => {
      const step = script[requests.count++];

      return step ?? fauxAssistantMessage('Done.');
    }),
  );
  models.setProvider(faux.provider);

  const registry = createRegistry();

  registry.install(defineExtension({ name: 'poke', tools: [poke], hooks: [refuse] }));
  registry.install(defineExtension({ name: 'repeats', hooks: [repeatedBlocksHook] }));

  const harness = await Harness.open(new MemoryStorage(), { models, registry }, CONTEXT);

  harnesses.push(harness);

  const root = await harness.root(CONTEXT, {
    agent: { model: { provider: 'fixture', modelId: 'fixture' } },
  });

  return { root, requests };
};

const ask = async (root: Conversation, content: string) =>
  (await root.submit({ type: 'input', content }, CONTEXT)).wait(CONTEXT);

const lastResult = async (root: Conversation) => {
  const page = await root.entries({ order: 'descending' }, 20, undefined, CONTEXT);

  return page.items.find((entry) => ToolResultEntry.is(entry));
};

test(`the same call blocked ${BLOCK_LIMIT} times in a row ends the turn`, async () => {
  const { root, requests } = await open(Array.from({ length: 10 }, () => call()));

  await ask(root, 'Poke it.');

  expect(requests.count).toBe(BLOCK_LIMIT);

  const result = await lastResult(root);

  expect(
    ToolResultEntry.is(result) && result.data.diagnostics.map((diagnostic) => diagnostic.code),
  ).toEqual(['blocked', 'repeated_block']);
});

test("a call that goes through, or the owner's next message, starts the count again", async () => {
  const { root, requests } = await open([
    call(),
    call(),
    call(true),
    call(),
    call(),
    call(),
    // The next turn: one refusal, then an answer.
    call(),
  ]);

  await ask(root, 'Poke it.');

  expect(requests.count).toBe(6);

  await ask(root, 'Try once more.');

  // Without the reset its first refusal would have ended the turn, before the answer.
  expect(requests.count).toBe(8);
});

test('a compaction entry does not start a new turn', async () => {
  const { root } = await open([]);

  const { user, compaction } = await root.commit(async (tx) => {
    const user = await tx.appendEntry(UserEntry, root.id, {
      model: [{ role: 'user', content: 'Keep going.', timestamp: 1 }],
    });

    const compaction = await tx.appendEntry(CompactionEntry, root.id, {
      head: user.id,
      data: { reason: 'threshold' },
      model: [{ role: 'user', content: 'Summary.', timestamp: 2 }],
    });

    return { user, compaction };
  }, CONTEXT);

  expect(startsTurn(user)).toBe(true);
  expect(startsTurn(compaction)).toBe(false);
});
