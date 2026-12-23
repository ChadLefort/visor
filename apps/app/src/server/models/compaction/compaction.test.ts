import { afterEach, expect, test } from 'bun:test';
import { tmpdir } from 'node:os';

import { BACKGROUND_CONTEXT as CONTEXT } from '@earendil-works/chord/context';
import { createModels } from '@earendil-works/pi-ai/models';
import { fauxAssistantMessage, fauxProvider } from '@earendil-works/pi-ai/providers/faux';
import { openaiCodexProvider } from '@earendil-works/pi-ai/providers/openai-codex';
import { xaiProvider } from '@earendil-works/pi-ai/providers/xai';
import {
  CompactionTask,
  createRegistry,
  defineExtension,
  hook,
  MemoryStorage,
} from '@earendil-works/pi-durable';
import { eventually } from '@visor/testing/eventually.fixture';

import type { Application } from '~/server/runtime/application';
import { openFixtureApplication, settleChat } from '~/server/runtime/application.fixture';
import { loadConfig } from '~/server/runtime/config.fixture';
import { openHarness } from '~/server/runtime/harness';
import { BoardDoc } from '~/server/workflow/documents';

import { compactionSettings } from './compaction';
import { earlySummaryStart } from './early-start';

const cleanups: (() => Promise<void>)[] = [];

afterEach(async () => {
  for (const cleanup of cleanups.splice(0).reverse()) await cleanup();
});

const largeModel = { id: 'claude-large', contextWindow: 1_000_000 };

const createLargeModels = (contextWindow = largeModel.contextWindow) => {
  const models = createModels();

  const faux = fauxProvider({
    provider: 'fixture',
    models: [{ ...largeModel, contextWindow }],
    tokensPerSecond: Infinity,
  });

  faux.setResponses(Array.from({ length: 20 }, () => fauxAssistantMessage('Answer.')));
  models.setProvider(faux.provider);

  return models;
};

const startOf = (models: ReturnType<typeof createModels>) => {
  const model = models.getModel('fixture', 'claude-large');
  const start = model && earlySummaryStart(model, true);

  if (start === undefined) throw new Error('The fixture model has no early start.');

  return start;
};

// oxlint-disable-next-line visor/comments -- Pi's own estimate
// Pi counts 3.5 characters to a token.
const textOf = (tokens: number) => 'word '.repeat(Math.ceil((tokens * 3.5) / 5));

const summarizes = async (
  models: ReturnType<typeof createModels>,
  tokens: number,
  early: boolean,
) => {
  let asked = false;
  const registry = createRegistry();

  registry.install(
    defineExtension({
      name: 'fixture.compactions',
      hooks: [
        hook(CompactionTask, {
          beforeCompact: () => {
            asked = true;

            return { kind: 'decline' };
          },
        }),
      ],
    }),
  );

  const { harness, root } = await openHarness(
    new MemoryStorage(),
    models,
    registry,
    { cacheRetention: () => 'short', compaction: () => compactionSettings(models, early) },
    { setUp: async () => {} },
  );

  cleanups.push(() => harness.close(CONTEXT));
  await root.configure({ model: { provider: 'fixture', modelId: 'claude-large' } }, CONTEXT);

  for (const content of ['First.', textOf(tokens)]) {
    await (await root.submit({ type: 'input', content }, CONTEXT)).wait(CONTEXT);
  }

  await root.waitForIdle(CONTEXT);

  return asked;
};

test('a large model summarizes from its early start, and only with the switch on', async () => {
  const models = createLargeModels();
  const start = startOf(models);

  expect(await summarizes(models, start - 5000, true)).toBe(false);
  expect(await summarizes(models, start + 5000, true)).toBe(true);
  expect(await summarizes(models, start + 5000, false)).toBe(false);
});

test('a model whose usual start already comes first keeps it', async () => {
  // oxlint-disable-next-line visor/comments -- Pi Durable's default policy
  // Pi starts 49,152 tokens before the window ends, which is 360,848 here.
  const models = createLargeModels(410_000);

  expect(startOf(models)).toBeGreaterThan(360_848);
  expect(await summarizes(models, 358_000, true)).toBe(false);
  expect(await summarizes(models, 363_000, true)).toBe(true);
});

test('Codex, which takes only a plan, starts where it always has', () => {
  const models = createModels();

  models.setProvider(openaiCodexProvider());
  expect(compactionSettings(models, true)).toEqual(compactionSettings(models, false));
});

test.each([
  ['a plan', true],
  ['an API key', false],
])('a price step counts by how the owner signed in: %s', (_name, plan) => {
  const models = createModels();

  models.setProvider(xaiProvider());

  const overrides = compactionSettings(
    Object.assign(models, { isUsingSubscription: () => plan }),
    true,
  ).modelOverrides;

  expect(Object.keys(overrides ?? {}).includes('xai/grok-4.7')).toBe(!plan);
});

const ticket = { key: 'PROJ-1234', summary: 'Long chat', description: '' };

const openLongChat = async (app: Application) => {
  await app.jira.createTicket(ticket);
  await settleChat(app, ticket.key);

  const board = await app.harness.snapshot(BoardDoc, app.root.id, CONTEXT);
  const id = board?.tickets[ticket.key];
  const conversation = id && (await app.harness.conversation(id, CONTEXT));

  if (!conversation) throw new Error('Missing fixture conversation.');

  return {
    say: async (content: string) => {
      await conversation.submit({ type: 'input', content }, CONTEXT);
      await conversation.waitForIdle(CONTEXT);
    },
    summarized: async () =>
      (await app.conversations.snapshot(ticket.key)).messages.some(({ id }) =>
        id.endsWith(':compacted'),
      ),
  };
};

const openWith = async (models: ReturnType<typeof createLargeModels>) => {
  const app = await openFixtureApplication({
    config: loadConfig({ JIRA_WORKSPACE: tmpdir() }),
    storage: new MemoryStorage(),
    modelOptions: {
      createRuntime: async () =>
        Object.assign(models, { registerNativeProvider: models.setProvider.bind(models) }),
      readGlobalSettings: () => ({ defaultProvider: 'fixture', defaultModel: 'claude-large' }),
    },
  });

  cleanups.push(() => app.close());

  return app;
};

test('asking to compact a short chat says there is nothing to compact, and a long one is summarized', async () => {
  const app = await openWith(createLargeModels());
  const chat = await openLongChat(app);

  await expect(app.conversations.compact(ticket.key)).rejects.toMatchObject({
    code: 'invalid-request',
    message: "There's nothing to compact yet.",
  });
  expect(await chat.summarized()).toBe(false);

  await chat.say(textOf(50_000));
  await chat.say('Still here?');
  await app.conversations.compact(ticket.key);
  await eventually(chat.summarized);

  await expect(app.conversations.compact(ticket.key)).rejects.toThrow('nothing to compact');
});

test('turning the switch on and off reaches a chat that already exists', async () => {
  const models = createLargeModels();
  const app = await openWith(models);

  const saveSwitch = async (summarizeEarly: boolean | undefined) => {
    const { revision, settings } = await app.settings.snapshot();

    await app.settings.update({ revision, settings: { ...settings, summarizeEarly } });
  };

  const chat = await openLongChat(app);

  await saveSwitch(false);
  await chat.say(textOf(startOf(models) + 100_000));
  await chat.say('Still here?');
  expect(await chat.summarized()).toBe(false);

  await saveSwitch(undefined);
  await chat.say('And now?');
  await eventually(chat.summarized);
});
