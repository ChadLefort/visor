import { afterEach, expect, spyOn, test } from 'bun:test';
import { tmpdir } from 'node:os';

import { BACKGROUND_CONTEXT } from '@earendil-works/chord/context';
import { createModels } from '@earendil-works/pi-ai/models';
import { fauxAssistantMessage, fauxProvider } from '@earendil-works/pi-ai/providers/faux';
import { AgentDoc, MemoryStorage } from '@earendil-works/pi-durable';
import type { ProviderUsageAccount } from '@visor/shared/models/provider-usage';
import { eventually } from '@visor/testing/eventually.fixture';

import { createAuthFixture } from '@/server/auth/auth.fixture';
import type { ApplicationModelsOptions } from '@/server/models/model-runtime';
import type { FavoriteRepository } from '@/server/models/settings/favorites';
import { pickerPreferencesFromSettings } from '@/server/models/settings/model-preferences';
import { createSettingsRepository, type SettingsRepository } from '@/server/settings/repository';
import { createMemorySettings } from '@/server/settings/settings.fixture';
import { BoardDoc } from '@/server/workflow/documents';

import type { Application } from './application';
import { openFixtureApplication as openApplication, settleChat } from './application.fixture';
import { loadConfig } from './config.fixture';

const cleanups: (() => Promise<void>)[] = [];

afterEach(async () => {
  for (const cleanup of cleanups.splice(0).reverse()) await cleanup();
});

const input = (key = 'PROJ-1') => ({
  key,
  summary: 'Scripted preferences fixture',
  description: '',
});

// The ticket's first turn ends with it waiting on the owner.
const settled = async (app: Application, key = 'PROJ-1') => {
  await settleChat(app, key);
  expect((await app.conversations.snapshot(key)).ticket.status).toBe('waiting');
};

const fixture = (provider = 'alpha') => {
  const scripted = fauxProvider({
    provider,
    models: [
      { id: 'a', name: 'Zebra' },
      { id: 'b', name: 'Alpha' },
    ],
    tokensPerSecond: Infinity,
  });

  scripted.setResponses([
    fauxAssistantMessage('Scripted result; no external actions.'),
    fauxAssistantMessage('Second scripted result; no external actions.'),
  ]);

  const beta = fauxProvider({ provider: 'beta', models: [{ id: 'c' }] });

  const models = createModels({
    authContext: { env: async () => undefined, fileExists: async () => false },
  });

  models.setProvider(scripted.provider);
  models.setProvider(beta.provider);

  const options: ApplicationModelsOptions = {
    createRuntime: async () =>
      Object.assign(models, { registerNativeProvider: models.setProvider.bind(models) }),
    readGlobalSettings: () => ({ defaultProvider: provider, defaultModel: 'a' }),
  };

  return { options, scripted };
};

const conversationFor = async (app: Application, key = 'PROJ-1') => {
  const board = await app.harness.snapshot(BoardDoc, app.root.id, BACKGROUND_CONTEXT);
  const id = board?.tickets[key];

  if (!id) throw new Error('Missing fixture ticket.');

  return id;
};

const observedAccount = (): ProviderUsageAccount => ({
  label: 'Anthropic',
  credentialSource: 'pi-oauth',
  status: 'success',
  observedAt: '2026-01-01T00:00:00.000Z',
  cacheAgeMs: 0,
  stale: false,
  limits: [
    {
      label: '5-hour limit',
      percentage: 32,
      percentageMeaning: 'used',
      resetLabel: null,
      resetAt: null,
    },
  ],
});

type OwnerFixture = Awaited<ReturnType<typeof createAuthFixture>>;

type FavoritesSetup = {
  config: ReturnType<typeof loadConfig>;
  ownerFixture: OwnerFixture;
  options: ApplicationModelsOptions;
  favorites: FavoriteRepository;
};

const favoritesSetup = async () => {
  const ownerFixture = await createAuthFixture();

  cleanups.push(ownerFixture.close);

  const favorites = (await createSettingsRepository(ownerFixture.store)).favorites;
  const { options, scripted } = fixture();

  const preferences = {
    ...pickerPreferencesFromSettings({ includeModels: { alpha: ['a', 'b'], beta: ['c'] } }),
    favorites: ['alpha/a', 'unknown/retained'],
  };

  options.readPickerPreferences = () => preferences;

  const config = loadConfig({
    JIRA_WORKSPACE: tmpdir(),
    VISOR_DATABASE: ownerFixture.database,
  });

  return { setup: { config, ownerFixture, options, favorites }, scripted, preferences };
};

const openWithFavorites = async ({ config, ownerFixture, options, favorites }: FavoritesSetup) => {
  const app = await openApplication({
    config,
    storage: await ownerFixture.store.openStorage(),
    modelOptions: options,
    settings: { ...createMemorySettings(config), favorites },
  });

  cleanups.push(() => app.close());

  return app;
};

const expectRejectedFavorites = async (app: Application) => {
  await expect(
    app.models.setModelFavorite('PROJ-1', {
      provider: 'unknown',
      modelId: 'invented',
      favorite: true,
    }),
  ).rejects.toThrow('Only available');
  await expect(
    app.models.setModelFavorite('PROJ-1', {
      provider: 'unknown',
      modelId: 'invented',
      favorite: false,
    }),
  ).rejects.toThrow('existing favorite');
};

const expectReopenedFavorites = async (
  setup: FavoritesSetup,
  preferences: ReturnType<typeof pickerPreferencesFromSettings>,
  scripted: ReturnType<typeof fixture>['scripted'],
  calls: number,
) => {
  const reopened = await openWithFavorites(setup);

  expect((await reopened.models.modelsForTicket('PROJ-1')).preferences?.favorites).toEqual([
    'alpha/b',
    'beta/c',
  ]);
  expect(scripted.state.callCount).toBe(calls);
  await reopened.close();
  setup.options.readPickerPreferences = () => ({ ...preferences, profile: 'work' });

  const work = await openWithFavorites(setup);

  expect((await work.models.modelsForTicket('PROJ-1')).preferences).toMatchObject({
    profile: 'work',
    favorites: ['alpha/a'],
  });
};

test('filters exact credential-aware choices, imports favorites read-only, and persists serialized overrides without model requests', async () => {
  const { setup, scripted, preferences } = await favoritesSetup();
  const app = await openWithFavorites(setup);

  await app.jira.createTicket(input());
  await app.jira.createTicket(input('PROJ-2'));
  await settled(app);
  await settled(app, 'PROJ-2');

  const before = await app.harness.inspect(BACKGROUND_CONTEXT);
  const id = await conversationFor(app);
  const agent = await app.harness.snapshot(AgentDoc, id, BACKGROUND_CONTEXT);
  const calls = scripted.state.callCount;

  expect((await app.models.modelsForTicket('PROJ-1')).preferences).toEqual({
    profile: 'personal',
    favorites: ['alpha/a'],
    filter: 'pi-model-switcher',
  });
  preferences.profile = 'work';
  await Promise.all([
    app.models.setModelFavorite('PROJ-1', { provider: 'alpha', modelId: 'b', favorite: true }),
    app.models.setModelFavorite('PROJ-2', { provider: 'beta', modelId: 'c', favorite: true }),
  ]);
  await app.models.setModelFavorite('PROJ-1', { provider: 'alpha', modelId: 'a', favorite: false });

  const answer = await app.models.setModelFavorite('PROJ-1', {
    provider: 'alpha',
    modelId: 'a',
    favorite: false,
  });

  // The answer is the profile's favorites, kept or not by a list; each list shows its own.
  expect(answer).toEqual({ favorites: ['unknown/retained', 'alpha/b', 'beta/c'] });

  const catalog = await app.models.modelsForTicket('PROJ-1');

  expect(catalog.models.map((model) => `${model.provider}/${model.id}`)).toEqual([
    'alpha/b',
    'beta/c',
    'alpha/a',
  ]);
  expect(catalog.preferences?.favorites).toEqual(['alpha/b', 'beta/c']);
  expect(catalog.preferences?.profile).toBe('personal');
  preferences.profile = 'personal';
  expect((await app.models.modelsForTicket('PROJ-2')).preferences).toEqual(catalog.preferences);
  expect(preferences.favorites).toEqual(['alpha/a', 'unknown/retained']);
  expect(scripted.state.callCount).toBe(calls);
  expect((await app.harness.inspect(BACKGROUND_CONTEXT)).submissions).toEqual(before.submissions);
  expect(await app.harness.snapshot(AgentDoc, id, BACKGROUND_CONTEXT)).toEqual(agent);
  expect(await setup.favorites.read('personal')).toHaveLength(3);
  await app.models.setModelFavorite('PROJ-1', {
    provider: 'unknown',
    modelId: 'retained',
    favorite: false,
  });
  await expectRejectedFavorites(app);
  await app.close();
  await expectReopenedFavorites(setup, preferences, scripted, calls);
});

const openRepairApp = async (profile: OwnerFixture, settings: SettingsRepository) => {
  const { options, scripted } = fixture();
  const runtime = { initialized: 0 };
  const createRuntime = options.createRuntime;

  if (!createRuntime) throw new Error('Missing fixture runtime.');

  const app = await openApplication({
    config: loadConfig({
      VISOR_DATABASE: profile.database,
      VISOR_PROVIDER: 'unavailable-provider',
      VISOR_MODEL: 'missing',
    }),
    storage: await profile.store.openStorage(),
    modelOptions: {
      ...options,
      createRuntime: async (options) => {
        runtime.initialized++;

        return createRuntime(options);
      },
      readSettingsCatalog: async () => ({
        models: [],
        preferences: pickerPreferencesFromSettings(undefined),
      }),
    },
    settings,
  });

  cleanups.push(() => app.close());

  return { app, scripted, runtime };
};

test('saved model repairs an unavailable startup default without restarting', async () => {
  const profile = await createAuthFixture();

  cleanups.push(profile.close);

  const settings = await createSettingsRepository(profile.store);
  const initial = await settings.read();
  const { app, scripted, runtime } = await openRepairApp(profile, settings);
  const before = runtime.initialized;

  await app.models.modelsForSettings();
  expect(runtime.initialized).toBe(before);
  expect(scripted.state.callCount).toBe(0);

  const saved = await app.settings.update({
    revision: initial.revision,
    settings: { ...initial.settings, provider: 'alpha', model: 'b' },
  });

  expect(saved.restartRequired).toBe(false);

  const task = await app.localTasks.createLocalTask({
    title: 'Repaired model fixture',
    body: '',
    planning: 'ready',
  });

  await app.localTasks.startLocalTask(task.id, { revision: task.revision });
  await eventually(() => scripted.state.callCount === 1);
  // A runtime that loaded with a broken default is kept.
  expect(runtime.initialized).toBe(before);

  const board = await app.harness.snapshot(BoardDoc, app.root.id, BACKGROUND_CONTEXT);
  const owner = Object.values(board?.tickets ?? {})[0];

  if (!owner) throw new Error('Missing started fixture.');

  expect((await app.harness.snapshot(AgentDoc, owner, BACKGROUND_CONTEXT))?.model).toEqual({
    provider: 'alpha',
    modelId: 'b',
  });

  const next = await app.settings.update({
    revision: saved.revision,
    settings: { ...saved.settings, model: 'a' },
  });

  expect(next.restartRequired).toBe(false);
  expect((await app.harness.snapshot(AgentDoc, owner, BACKGROUND_CONTEXT))?.model).toEqual({
    provider: 'alpha',
    modelId: 'b',
  });
});

test('never broadens empty picker filters, rejects excluded favorite adds and mode mismatches, and ignores enabledModels', async () => {
  const { options } = fixture();

  options.readGlobalSettings = () => ({
    defaultProvider: 'alpha',
    defaultModel: 'a',
    modelSwitcher: { includeModels: { alpha: [], beta: [] } },
  });

  const app = await openApplication({
    config: loadConfig({ JIRA_WORKSPACE: tmpdir() }),
    storage: new MemoryStorage(),
    modelOptions: options,
  });

  cleanups.push(() => app.close());
  await app.jira.createTicket(input());
  await settled(app);
  expect((await app.models.modelsForTicket('PROJ-1')).models).toEqual([]);
  await expect(
    app.models.setModelFavorite('PROJ-1', { provider: 'alpha', modelId: 'a', favorite: true }),
  ).rejects.toThrow('included in the Pi model picker');
  expect((await app.conversations.snapshot('PROJ-1')).agent.model.id).toBe('a');
});

test('a new chat picks from the same usable models as a running chat', async () => {
  const { options } = fixture();

  const app = await openApplication({
    config: loadConfig({ JIRA_WORKSPACE: tmpdir() }),
    storage: new MemoryStorage(),
    modelOptions: options,
  });

  cleanups.push(() => app.close());
  await app.jira.createTicket(input());
  await settled(app);

  const ticket = await app.models.modelsForTicket('PROJ-1');
  const fresh = await app.models.availableModels();

  expect(fresh.availability).toBe('available');
  expect(fresh.models).toEqual(ticket.models);
  expect(fresh.preferences).toEqual(ticket.preferences);
  expect(fresh.workspace.path).toBeNull();
});

test('disabled execution never reads global picker data or queries usage without a selected task provider', async () => {
  let reads = 0;
  let queries = 0;

  const fail = () => {
    reads++;
    throw new Error('No real settings should be read');
  };

  const app = await openApplication({
    config: loadConfig({}),
    storage: new MemoryStorage(),
    modelOptions: {
      createRuntime: async () => {
        throw new Error('No live runtime');
      },
      readGlobalSettings: fail,
      readPickerPreferences: fail,
      providerUsage: {
        transport: async () => {
          queries++;
          throw new Error('No usage query');
        },
      },
    },
  });

  cleanups.push(() => app.close());
  expect((await app.dashboard()).tickets).toEqual([]);
  expect(reads).toBe(0);
  expect(queries).toBe(0);
});

test('usage is automatic for supported task providers, stays separate from quota/tokens, and singleflights snapshot polling', async () => {
  const { options } = fixture('anthropic');
  let queries = 0;
  let now = 0;
  let complete: (account: ProviderUsageAccount | null) => void = () => {};

  options.providerUsage = {
    now: () => now,
    transport: async (request) => {
      expect(request).toEqual({ protocolVersion: 2, family: 'anthropic' });
      queries++;

      return new Promise((resolve) => {
        complete = resolve;
      });
    },
  };

  const config = loadConfig({ JIRA_WORKSPACE: tmpdir() });

  const enabled = await openApplication({
    config,
    storage: new MemoryStorage(),
    modelOptions: options,
  });

  cleanups.push(() => enabled.close());
  await enabled.jira.createTicket(input());
  await settled(enabled);

  for (let index = 0; index < 20; index++)
    expect((await enabled.conversations.snapshot('PROJ-1')).agent.providerUsage?.state).toBe(
      'loading',
    );

  expect(queries).toBe(1);
  complete(observedAccount());
  await Bun.sleep(0);

  const snapshot = await enabled.conversations.snapshot('PROJ-1');

  expect(snapshot.agent.providerUsage).toMatchObject({
    state: 'ready',
    label: 'Provider account limits',
    account: { label: 'Anthropic' },
  });
  now = 59999;
  await enabled.conversations.snapshot('PROJ-1');
  expect(queries).toBe(1);
  now = 300000;
  await enabled.conversations.snapshot('PROJ-1');
  await Bun.sleep(0);
  expect(queries).toBe(2);
  complete(observedAccount());
});

test('application close cancels and drains the owned usage query before closing the harness', async () => {
  const { options } = fixture('anthropic');
  let cancelled = false;
  let drained = false;

  options.providerUsage = {
    transport: async (_request, signal) =>
      new Promise((_resolve, reject) => {
        signal.addEventListener(
          'abort',
          () => {
            cancelled = true;
            setTimeout(() => {
              drained = true;
              reject(new Error('secret unavailable'));
            }, 10);
          },
          { once: true },
        );
      }),
  };

  const app = await openApplication({
    config: loadConfig({
      JIRA_WORKSPACE: tmpdir(),
    }),
    storage: new MemoryStorage(),
    modelOptions: options,
  });

  cleanups.push(() => app.close());
  await app.jira.createTicket(input());
  await settled(app);

  const closeHarness = app.harness.close.bind(app.harness);

  const closing = spyOn(app.harness, 'close').mockImplementation(async (context) => {
    expect(drained).toBe(true);

    return closeHarness(context);
  });

  try {
    await app.close();
    expect(cancelled).toBe(true);
    expect(drained).toBe(true);
    expect(closing).toHaveBeenCalledTimes(1);
  } finally {
    closing.mockRestore();
  }
});
