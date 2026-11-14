import { afterEach, expect, it, mock, spyOn } from 'bun:test';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { BACKGROUND_CONTEXT } from '@earendil-works/chord/context';
import { createModels, type RefreshModelsContext } from '@earendil-works/pi-ai/models';
import { fauxAssistantMessage, fauxProvider } from '@earendil-works/pi-ai/providers/faux';
import * as openai from '@earendil-works/pi-ai/providers/openai';
import { AgentDoc, configure, MemoryStorage, UsageDoc } from '@earendil-works/pi-durable';
import type { Ticket } from '@visor/shared/types';

import { parseAgentSettings } from '@/server/models/agent';
import { BoardDoc } from '@/server/workflow/documents';

import type { Application } from './application';
import {
  createFixtureModels,
  openFixtureApplication as openApplication,
  settleChat,
} from './application.fixture';
import { loadConfig } from './config.fixture';

const scriptedRuntime = () => {
  const models = createModels();

  models.setProvider(openai.openaiProvider());

  return {
    createRuntime: async () =>
      Object.assign(models, { registerNativeProvider: models.setProvider.bind(models) }),
    readGlobalSettings: () => ({ defaultProvider: 'openai', defaultModel: 'gpt-4.1' }),
  };
};

const cleanups: (() => Promise<void>)[] = [];

afterEach(async () => {
  for (const cleanup of cleanups.splice(0).reverse()) await cleanup();

  mock.restore();
});

const ticketInput = { key: 'PROJ-1234', summary: 'Settings fixture', description: '' };
const fixtureSettings = { provider: 'fixture', modelId: 'fixture', thinkingLevel: 'off' } as const;

const conversationFor = async (app: Application) => {
  const board = await app.harness.snapshot(BoardDoc, app.root.id, BACKGROUND_CONTEXT);
  const id = board?.tickets[ticketInput.key];
  const conversation = id ? await app.harness.conversation(id, BACKGROUND_CONTEXT) : undefined;

  if (!conversation) throw new Error('Missing fixture conversation.');

  return conversation;
};

// The ticket's turn ends with it waiting on the owner.
const untilWaiting = async (app: Application) => {
  await settleChat(app, ticketInput.key);

  const view = await app.conversations.snapshot(ticketInput.key);

  expect(view.ticket.status).toBe('waiting');

  return view;
};

const openWaitingFixture = async () => {
  const app = await openApplication({
    config: loadConfig({ JIRA_WORKSPACE: tmpdir() }),
    storage: new MemoryStorage(),
    modelOptions: createFixtureModels().options,
  });

  cleanups.push(() => app.close());
  await app.jira.createTicket(ticketInput);
  await untilWaiting(app);

  return app;
};

// Keep real catalog metadata, but replace every request path before opening the application.
const scriptOpenai = (
  real: ReturnType<typeof openai.openaiProvider>,
  faux: ReturnType<typeof fauxProvider>,
  refreshModels?: (context: RefreshModelsContext) => Promise<void>,
) =>
  spyOn(openai, 'openaiProvider').mockImplementation(() => ({
    ...real,
    auth: faux.provider.auth,
    stream: faux.provider.stream,
    streamSimple: faux.provider.streamSimple,
    ...(refreshModels ? { refreshModels } : {}),
  }));

const inflateUsage = async (app: Application) => {
  const conversation = await conversationFor(app);

  await conversation.commit(async (tx) => {
    const usage = await tx.doc(UsageDoc, conversation.id);
    const modelUsage = Object.values(usage.models)[0];

    if (!modelUsage) throw new Error('Missing fixture usage.');

    modelUsage.input = 100000000;
    modelUsage.output = 100000000;
  }, BACKGROUND_CONTEXT);
};

it('offers the injected model and persists settings after Stop without another request', async () => {
  const app = await openWaitingFixture();
  const catalog = await app.models.modelsForTicket(ticketInput.key);

  expect(catalog.models).toHaveLength(1);
  expect(catalog.models[0]).toMatchObject({
    provider: 'fixture',
    id: 'fixture',
  });
  expect(catalog.workspace).toEqual({
    path: null,
    branch: null,
    reason: 'The worktree is created when Reproduce begins.',
  });
  await app.conversations.stop(ticketInput.key);

  const before = await app.harness.inspect(BACKGROUND_CONTEXT);
  const choice = await app.models.updateSettings(ticketInput.key, fixtureSettings);

  // The answer is just the new choice; the rest is read with the conversation.
  expect(choice).toEqual({ model: catalog.models[0], thinkingLevel: 'off', fast: false });

  const view = await app.conversations.snapshot(ticketInput.key);

  expect(view.agent.model).toEqual(catalog.models[0]);
  expect(view.agent.thinkingLevel).toBe('off');
  expect(view.agent.context.tokens).toBeGreaterThan(0);
  expect(view.agent.context.estimated).toBe(true);
  expect(view.agent.context.reason).toContain("The provider's count from the latest reply");
  expect(view.agent.quota.reason).toContain('does not expose');
  expect((await app.harness.inspect(BACKGROUND_CONTEXT)).submissions).toEqual(before.submissions);

  const state = await app.harness.snapshot(
    AgentDoc,
    (await conversationFor(app)).id,
    BACKGROUND_CONTEXT,
  );

  expect(state?.thinkingLevel).toBe('off');
  await inflateUsage(app);

  const inflated = await app.conversations.snapshot(ticketInput.key);

  expect(inflated.usage.input).toBe(100000000);
  expect(inflated.agent.context.tokens).toBe(view.agent.context.tokens);

  for (const settings of [
    { ...fixtureSettings, provider: 'openai', modelId: 'gpt-6-sol' },
    { ...fixtureSettings, modelId: 'missing' },
    { ...fixtureSettings, thinkingLevel: 'turbo' },
  ])
    // As the route reads a body.
    await expect(
      (async () => app.models.updateSettings(ticketInput.key, parseAgentSettings(settings)))(),
    ).rejects.toThrow();

  await expect(app.models.modelsForTicket('PROJ-9999')).rejects.toThrow('Ticket not found.');
  await app.conversations.stop(ticketInput.key);
  await app.models.updateSettings(ticketInput.key, fixtureSettings);
  expect((await app.conversations.snapshot(ticketInput.key)).ticket.status).toBe('waiting');
});

it('keeps transcript display bounded while estimating the complete active context', async () => {
  const app = await openWaitingFixture();
  const conversation = await conversationFor(app);

  await conversation.commit(async (tx) => {
    for (let index = 0; index < 220; index++)
      await tx.appendEntry(conversation.id, {
        kind: 'fixture.transcript',
        model: [
          { role: 'user', content: `Entry ${index}: ${'context '.repeat(100)}`, timestamp: index },
        ],
      });
  }, BACKGROUND_CONTEXT);

  const view = await app.conversations.snapshot(ticketInput.key);

  expect(view.messages).toHaveLength(200);
  expect(view.messages[0].text).toStartWith('Entry 20:');
  expect(view.agent.context.tokens).toBeGreaterThan(220 * 200);
});

it('initializes a new reasoning-only model with its first supported thinking level', async () => {
  const real = openai.openaiProvider();
  const faux = fauxProvider({ provider: 'openai', tokensPerSecond: 100000 });

  scriptOpenai(real, faux);

  const requests: { model: string; thinking: string | undefined }[] = [];

  faux.setResponses([
    (_context, options, _state, model) => {
      requests.push({ model: model.id, thinking: options?.reasoning });

      return fauxAssistantMessage('Scripted research completed.');
    },
  ]);

  const app = await openApplication({
    config: loadConfig({
      JIRA_WORKSPACE: tmpdir(),
      VISOR_MODEL: 'gpt-5',
    }),
    storage: new MemoryStorage(),
    modelOptions: scriptedRuntime(),
  });

  cleanups.push(() => app.close());

  const ticket = await app.jira.createTicket(ticketInput);
  const view = await untilWaiting(app);

  expect(requests).toEqual([{ model: 'gpt-5', thinking: 'minimal' }]);
  expect(view.agent.thinkingLevel).toBe('minimal');
  expect(view.agent.model.thinkingLevels).toEqual(['minimal', 'low', 'medium', 'high']);
  expect(view.agent.model.thinkingLevels).toContain(view.agent.thinkingLevel);

  const conversation = await conversationFor(app);

  expect(
    (await app.harness.snapshot(AgentDoc, conversation.id, BACKGROUND_CONTEXT))?.thinkingLevel,
  ).toBe('minimal');

  await conversation.configure({ thinkingLevel: 'off' }, BACKGROUND_CONTEXT);
  expect((await app.jira.createTicket(ticketInput)).conversationId).toBe(ticket.conversationId);
  expect((await app.conversations.snapshot(ticketInput.key)).agent.thinkingLevel).toBe('off');
  expect(requests).toHaveLength(1);
});

type ScriptedRequest = { model: string; thinking: string | undefined };

type ApplicationConfig = ReturnType<typeof loadConfig>;

type ModelOptions = ReturnType<typeof scriptedRuntime>;

const liveSettings = { provider: 'openai', modelId: 'gpt-5', thinkingLevel: 'medium' } as const;

// The first request waits on a gate so settings change while it is in flight.
const gatedOpenai = () => {
  const real = openai.openaiProvider();
  const faux = fauxProvider({ provider: 'openai', tokensPerSecond: 100000 });

  const refresh = mock(async (context: RefreshModelsContext) => {
    expect(context.allowNetwork).toBe(false);
  });

  scriptOpenai(real, faux, refresh);

  const requests: ScriptedRequest[] = [];
  const asked = Promise.withResolvers<void>();
  let release = () => {};

  const gate = new Promise<void>((resolve) => {
    release = resolve;
  });

  cleanups.push(async () => {
    release();
  });
  faux.setResponses([
    async (_context, options, _state, model) => {
      requests.push({ model: model.id, thinking: options?.reasoning });
      asked.resolve();
      await gate;

      return fauxAssistantMessage('First request completed.');
    },
    (_context, options, _state, model) => {
      requests.push({ model: model.id, thinking: options?.reasoning });

      return fauxAssistantMessage('Second request completed.');
    },
  ]);

  // `asked` resolves once the first request is held at the gate.
  return { requests, asked: asked.promise, release, refresh };
};

const expectPinnedUpdate = async (app: Application, requests: ScriptedRequest[]) => {
  const catalog = await app.models.modelsForTicket(ticketInput.key);

  expect(catalog.models.every((model) => model.provider === 'openai')).toBe(true);

  const activeConversation = await conversationFor(app);
  const before = await app.harness.snapshot(AgentDoc, activeConversation.id, BACKGROUND_CONTEXT);
  const choice = await app.models.updateSettings(ticketInput.key, liveSettings);
  const after = await app.harness.snapshot(AgentDoc, activeConversation.id, BACKGROUND_CONTEXT);

  expect(after?.cwd).toBe(before?.cwd);
  expect(after?.tools).toEqual(before?.tools);
  expect(after?.instructions).toEqual(before?.instructions);

  expect(choice).toMatchObject({
    model: { id: 'gpt-5', contextWindow: 400000 },
    thinkingLevel: 'medium',
  });
  expect(requests).toEqual([{ model: 'gpt-4.1', thinking: undefined }]);
  await expect(
    app.models.updateSettings(ticketInput.key, { ...liveSettings, thinkingLevel: 'max' }),
  ).rejects.toThrow('does not support');
  await expect(app.models.updateSettings(ticketInput.key, fixtureSettings)).rejects.toThrow(
    'provider',
  );
};

const expectNextRequest = async (
  app: Application,
  requests: ScriptedRequest[],
  release: () => void,
) => {
  release();
  await untilWaiting(app);
  await app.conversations.message(
    ticketInput.key,
    'Continue with the next configured request.',
    'followUp',
    'settings-next-request',
  );
  await settleChat(app, ticketInput.key);
  expect(requests).toHaveLength(2);
  expect(requests[1]).toEqual({ model: 'gpt-5', thinking: 'medium' });
};

const expectReopenedSettings = async (config: ApplicationConfig, modelOptions: ModelOptions) => {
  const reopened = await openApplication({ config, modelOptions });

  cleanups.push(() => reopened.close());
  expect((await reopened.conversations.snapshot(ticketInput.key)).agent).toMatchObject({
    model: { id: 'gpt-5' },
    thinkingLevel: 'medium',
  });

  await reopened.close();
};

const expectWithoutWorkspace = async (config: ApplicationConfig, modelOptions: ModelOptions) => {
  const withoutWorkspace = await openApplication({
    config: { ...config, jiraWorkspace: undefined },
    modelOptions,
  });

  cleanups.push(() => withoutWorkspace.close());

  const executionConversation = await conversationFor(withoutWorkspace);

  await executionConversation.commit(
    (tx) => configure(tx, executionConversation.id, { instructions: 'Execution configuration' }),
    BACKGROUND_CONTEXT,
  );
  await expect(
    withoutWorkspace.models.updateSettings(ticketInput.key, liveSettings),
  ).resolves.toMatchObject({ model: { id: 'gpt-5' }, thinkingLevel: 'medium' });
  expect(
    await withoutWorkspace.harness.snapshot(AgentDoc, executionConversation.id, BACKGROUND_CONTEXT),
  ).toMatchObject({ instructions: 'Execution configuration' });
  expect((await withoutWorkspace.conversations.snapshot(ticketInput.key)).agent.thinkingLevel).toBe(
    'medium',
  );
};

it('pins an in-flight request while applying supported live settings to the next request and restart', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'visor-settings-'));

  cleanups.push(() => rm(directory, { recursive: true, force: true }));

  const { requests, asked, release, refresh } = gatedOpenai();

  const config = loadConfig({
    JIRA_WORKSPACE: tmpdir(),
    VISOR_MODEL: 'gpt-4.1',
    VISOR_DATABASE: join(directory, 'state.sqlite'),
  });

  const modelOptions = scriptedRuntime();
  const app = await openApplication({ config, modelOptions });

  cleanups.push(async () => {
    release();
    await app.close();
  });
  await app.jira.createTicket(ticketInput);
  await asked;
  expect(requests).toHaveLength(1);
  await expectPinnedUpdate(app, requests);
  await expectNextRequest(app, requests, release);

  const conversation = await conversationFor(app);

  await conversation.waitForIdle(BACKGROUND_CONTEXT);
  await app.close();
  await expectReopenedSettings(config, modelOptions);
  await expectWithoutWorkspace(config, modelOptions);
  expect(requests).toHaveLength(2);
  expect(refresh).toHaveBeenCalledTimes(3);
});

const openStoppedTicket = async (config: ApplicationConfig, modelOptions: ModelOptions) => {
  const app = await openApplication({ config, modelOptions });

  cleanups.push(() => app.close());
  await app.jira.createTicket(ticketInput);
  await untilWaiting(app);
  await app.conversations.stop(ticketInput.key);

  return app;
};

const expectPersistedSettings = async (
  config: ApplicationConfig,
  modelOptions: ModelOptions,
  status: Ticket['status'],
) => {
  const reopened = await openApplication({ config, modelOptions });

  cleanups.push(() => reopened.close());

  const persisted = await reopened.conversations.snapshot(ticketInput.key);

  expect(persisted.agent).toMatchObject({ model: { id: 'gpt-5' }, thinkingLevel: 'high' });
  expect(persisted.ticket.status).toBe(status);
};

it('persists model and thinking changes after Stop without executing another request', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'visor-stopped-settings-'));

  cleanups.push(() => rm(directory, { recursive: true, force: true }));

  const real = openai.openaiProvider();
  const faux = fauxProvider({ provider: 'openai', tokensPerSecond: 100000 });

  const refreshes: boolean[] = [];

  scriptOpenai(real, faux, async (context) => {
    refreshes.push(context.allowNetwork);
  });

  let requests = 0;

  faux.setResponses([
    () => {
      requests++;

      return fauxAssistantMessage('Scripted research; no external actions.');
    },
  ]);

  const config = loadConfig({
    JIRA_WORKSPACE: tmpdir(),
    VISOR_MODEL: 'gpt-4.1',
    VISOR_DATABASE: join(directory, 'state.sqlite'),
  });

  const modelOptions = scriptedRuntime();
  const app = await openStoppedTicket(config, modelOptions);
  const before = await app.conversations.snapshot(ticketInput.key);
  const inspection = await app.harness.inspect(BACKGROUND_CONTEXT);

  const settings = { provider: 'openai', modelId: 'gpt-5', thinkingLevel: 'high' } as const;
  const changed = await app.models.updateSettings(ticketInput.key, settings);

  const after = await app.conversations.snapshot(ticketInput.key);

  expect(changed).toMatchObject({ model: { id: 'gpt-5' }, thinkingLevel: 'high' });
  expect(after.agent).toMatchObject({ model: { id: 'gpt-5' }, thinkingLevel: 'high' });
  expect(after.ticket.status).toBe(before.ticket.status);
  expect(after.ticket.results).toEqual(before.ticket.results);
  expect((await app.harness.inspect(BACKGROUND_CONTEXT)).submissions).toEqual(
    inspection.submissions,
  );
  expect(requests).toBe(1);
  await app.close();
  await expectPersistedSettings(config, modelOptions, before.ticket.status);
  expect(requests).toBe(1);
  // Every catalog refresh, at start and on reopening, stayed offline.
  expect(new Set(refreshes)).toEqual(new Set([false]));
});
