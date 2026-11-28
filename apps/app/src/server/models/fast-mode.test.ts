import { afterEach, expect, it, mock, spyOn } from 'bun:test';
import { tmpdir } from 'node:os';

import { createModels } from '@earendil-works/pi-ai/models';
import { fauxAssistantMessage, fauxProvider } from '@earendil-works/pi-ai/providers/faux';
import * as openai from '@earendil-works/pi-ai/providers/openai';
import { MemoryStorage } from '@earendil-works/pi-durable';

import type { Application } from '~/server/runtime/application';
import {
  openFixtureApplication as openApplication,
  settleChat,
} from '~/server/runtime/application.fixture';
import { loadConfig } from '~/server/runtime/config.fixture';

const cleanups: (() => Promise<void>)[] = [];

afterEach(async () => {
  for (const cleanup of cleanups.splice(0).reverse()) await cleanup();

  mock.restore();
});

const ticket = { key: 'PROJ-1234', summary: 'Fast fixture', description: '' };

// Real OpenAI catalog metadata, with every request answered by the faux provider.
const openFastApp = async (env: Record<string, string>) => {
  const real = openai.openaiProvider();
  const faux = fauxProvider({ provider: 'openai', tokensPerSecond: 100000 });
  const payloads: unknown[] = [];

  spyOn(openai, 'openaiProvider').mockImplementation(() => ({
    ...real,
    auth: faux.provider.auth,
    stream: faux.provider.stream,
    streamSimple: faux.provider.streamSimple,
  }));
  faux.setResponses([
    async (_context, options, _state, model) => {
      payloads.push(await options?.onPayload?.({ model: model.id }, model));

      return fauxAssistantMessage('Scripted research completed.');
    },
  ]);

  const models = createModels();

  models.setProvider(openai.openaiProvider());

  const app = await openApplication({
    config: loadConfig({
      JIRA_WORKSPACE: tmpdir(),
      OPENAI_API_KEY: 'not-used-scripted-provider',
      VISOR_MODEL: 'gpt-5',
      ...env,
    }),
    storage: new MemoryStorage(),
    modelOptions: {
      createRuntime: async () =>
        Object.assign(models, { registerNativeProvider: models.setProvider.bind(models) }),
      readGlobalSettings: () => ({ defaultProvider: 'openai', defaultModel: 'gpt-5' }),
    },
  });

  cleanups.push(() => app.close());

  return { app, payloads };
};

// The ticket's turn ends with it waiting on the owner.
const untilWaiting = async (app: Application) => {
  await settleChat(app, ticket.key);

  const view = await app.conversations.snapshot(ticket.key);

  expect(view.ticket.status).toBe('waiting');

  return view;
};

it('asks OpenAI for its fast tier when Settings start tasks in fast mode', async () => {
  const { app, payloads } = await openFastApp({ VISOR_FAST_MODE: 'true' });

  await app.jira.createTicket(ticket);

  const view = await untilWaiting(app);

  expect(payloads).toEqual([{ model: 'gpt-5', service_tier: 'priority' }]);
  expect(view.agent).toMatchObject({ fast: true, model: { id: 'gpt-5', fast: true } });

  const changed = await app.models.updateSettings(ticket.key, {
    provider: 'openai',
    modelId: 'gpt-5',
    thinkingLevel: view.agent.thinkingLevel,
    fast: false,
  });

  expect(changed.fast).toBe(false);
});

it('leaves requests alone without fast mode', async () => {
  const { app, payloads } = await openFastApp({});

  await app.jira.createTicket(ticket);

  const view = await untilWaiting(app);

  expect(payloads).toEqual([{ model: 'gpt-5' }]);
  expect(view.agent).toMatchObject({ fast: false, model: { fast: true } });
});
