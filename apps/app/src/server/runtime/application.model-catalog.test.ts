import { expect, it, mock } from 'bun:test';
import { tmpdir } from 'node:os';

import { BACKGROUND_CONTEXT } from '@earendil-works/chord/context';
import { createModels } from '@earendil-works/pi-ai/models';
import { fauxProvider } from '@earendil-works/pi-ai/providers/faux';
import { MemoryStorage } from '@earendil-works/pi-durable';

import { createAuthFixture } from '@/server/auth/auth.fixture';
import { storeLocalTask } from '@/server/local-tasks/local-tasks.fixture';
import { createSettingsRepository } from '@/server/settings/repository';
import { parseSettings } from '@/server/settings/settings';
import { createMemorySettings } from '@/server/settings/settings.fixture';

import type { Application } from './application';
import { openFixtureApplication, seedProjects } from './application.fixture';
import { loadConfig } from './config.fixture';

const model = {
  provider: 'fixture',
  id: 'known',
  name: 'Known fixture',
  contextWindow: null,
  thinkingLevels: [],
};

const openMetadataApp = async (models = [model]) => {
  const owner = await createAuthFixture();
  const repository = await createSettingsRepository(owner.store);

  const readSettingsCatalog = mock(async () => ({ models }));

  const createRuntime = mock(async (): Promise<never> => {
    throw new Error('No live runtime');
  });

  const readGlobalSettings = mock((): never => {
    throw new Error('No startup settings read');
  });

  const app = await openFixtureApplication({
    config: loadConfig(),
    storage: new MemoryStorage(),
    modelOptions: { readSettingsCatalog, createRuntime, readGlobalSettings },
    settings: repository,
  });

  return { owner, repository, app, readSettingsCatalog, createRuntime, readGlobalSettings };
};

it('keeps both favorites when two are starred at the same time', async () => {
  const { owner, repository, app } = await openMetadataApp([model, { ...model, id: 'other' }]);

  try {
    await Promise.all([
      app.models.setSettingsModelFavorite({
        provider: 'fixture',
        modelId: 'known',
        favorite: true,
      }),
      app.models.setSettingsModelFavorite({
        provider: 'fixture',
        modelId: 'other',
        favorite: true,
      }),
    ]);

    expect(await repository.favorites.read()).toEqual(['fixture/known', 'fixture/other']);
  } finally {
    await app.close();
    await owner.close();
  }
});

it('discovers only on explicit settings catalog reads without models and keeps favorites apart from settings revisions', async () => {
  const { owner, repository, app, readSettingsCatalog, createRuntime, readGlobalSettings } =
    await openMetadataApp();

  try {
    const before = await repository.read();

    expect(readSettingsCatalog).not.toHaveBeenCalled();
    expect((await app.dashboard()).tickets).toEqual([]);

    const catalog = await app.models.modelsForSettings();

    expect(catalog.availability).toBe('known');
    expect(catalog.models).toEqual([model]);
    expect(catalog.preferences).toEqual({ favorites: [] });

    const favorite = await app.models.setSettingsModelFavorite({
      provider: 'fixture',
      modelId: 'known',
      favorite: true,
    });

    expect(favorite).toEqual({ favorites: ['fixture/known'] });
    expect((await app.models.modelsForSettings()).preferences?.favorites).toEqual([
      'fixture/known',
    ]);
    expect(await repository.favorites.read()).toEqual(['fixture/known']);
    expect(await repository.read()).toEqual(before);
    await expect(
      app.models.setSettingsModelFavorite({
        provider: 'fixture',
        modelId: 'invented',
        favorite: true,
      }),
    ).rejects.toThrow('Only known');
    await app.models.setSettingsModelFavorite({
      provider: 'fixture',
      modelId: 'known',
      favorite: false,
    });
    expect((await app.models.modelsForSettings()).preferences?.favorites).toEqual([]);
    // Only startup's model load, which failed.
    expect(createRuntime).toHaveBeenCalledTimes(1);
    expect(readGlobalSettings).not.toHaveBeenCalled();
    expect(readSettingsCatalog).toHaveBeenCalledTimes(1);

    const state = await app.harness.inspect(BACKGROUND_CONTEXT);

    // Only the chat cleanup, which runs no model, is scheduled, and nothing was submitted.
    expect(state.tasks.map((task) => task.record.kind)).toEqual(['durable.chat-prune']);
    expect(state.submissions).toEqual([]);
  } finally {
    await app.close();
    await owner.close();
  }
});

it('leaves out the models the owner left out and retries failed metadata reads without models', async () => {
  let attempts = 0;
  const config = loadConfig();
  const settings = createMemorySettings(config);

  await settings.chosenModels.write({ fixture: ['other'] });

  const app = await openFixtureApplication({
    config,
    storage: new MemoryStorage(),
    settings,
    modelOptions: {
      createRuntime: async () => Promise.reject(new Error('No live runtime')),
      readSettingsCatalog: async () => {
        if (++attempts === 1) throw new Error('Metadata unavailable');

        return { models: [model, { ...model, id: 'other' }] };
      },
    },
  });

  try {
    await expect(app.models.modelsForSettings()).rejects.toThrow('Metadata unavailable');
    expect((await app.models.modelsForSettings()).models.map(({ id }) => id)).toEqual(['other']);
    // A hidden model can still be starred, for when it shows again.
    expect(
      await app.models.setSettingsModelFavorite({
        provider: 'fixture',
        modelId: 'known',
        favorite: true,
      }),
    ).toEqual({ favorites: ['fixture/known'] });
    await expect(
      app.models.setSettingsModelFavorite({
        provider: 'fixture',
        modelId: 'invented',
        favorite: true,
      }),
    ).rejects.toThrow('Only known');
    expect(attempts).toBe(2);
  } finally {
    await app.close();
  }
});

const openDefaultsApp = async (enabledModels?: string[]) => {
  const owner = await createAuthFixture();
  const repository = await createSettingsRepository(owner.store);

  const models = createModels({
    authContext: { env: async () => undefined, fileExists: async () => false },
  });

  const first = fauxProvider({ provider: 'first', models: [{ id: 'a', reasoning: true }] });
  const second = fauxProvider({ provider: 'second', models: [{ id: 'b', reasoning: false }] });

  // Known, but not signed in here.
  const third = fauxProvider({ provider: 'third', models: [{ id: 'c' }, { id: 'd' }] });

  models.setProvider(first.provider);
  models.setProvider(second.provider);
  models.setProvider({
    ...third.provider,
    auth: {
      apiKey: { name: 'Fixture key', check: async () => undefined, resolve: async () => undefined },
    },
  });

  const app = await openFixtureApplication({
    config: loadConfig({}),
    storage: new MemoryStorage(),
    modelOptions: {
      createRuntime: async () =>
        Object.assign(models, { registerNativeProvider: models.setProvider.bind(models) }),
      readGlobalSettings: () => ({
        defaultProvider: 'first',
        defaultModel: 'a',
        defaultThinkingLevel: 'high',
        enabledModels,
      }),
    },
    settings: repository,
  });

  return { owner, repository, app };
};

const admitStopped = async (app: Application, key: string) => {
  await app.jira.createTicket({ key, summary: key, description: '' });
  await app.conversations.stop(key);

  return app.conversations.snapshot(key);
};

const expectGeneralTaskDefaults = async (app: Application) => {
  const general = await storeLocalTask(app, {
    title: 'New general task',
    body: '',
  });

  await app.localTasks.startLocalTask(general.id, { revision: 0 });
  await app.conversations.stop(general.id);
  expect((await app.conversations.snapshot(general.id)).agent.model.provider).toBe('second');
  expect((await app.conversations.snapshot(general.id)).agent.thinkingLevel).toBe('off');
};

it('applies saved model and thinking defaults only to future admissions, with Pi fallback and supported-level clamping', async () => {
  const { owner, repository, app } = await openDefaultsApp();
  const admit = (key: string) => admitStopped(app, key);

  try {
    const initial = await repository.read();

    await seedProjects(app, [tmpdir()]);
    await app.settings.update({
      revision: initial.revision,
      settings: { ...initial.settings, jiraProjects: { PROJ: [tmpdir()] } },
    });

    const existing = await admit('PROJ-1');

    expect(existing.agent.model.provider).toBe('first');
    expect(existing.agent.thinkingLevel).toBe('high');

    const baseline = await repository.read();

    const saved = await app.settings.update({
      revision: baseline.revision,
      settings: { ...baseline.settings, provider: 'second', model: 'b', thinkingLevel: 'high' },
    });

    expect(saved.restartRequired).toBe(false);
    expect((await app.conversations.snapshot('PROJ-1')).agent).toEqual(existing.agent);

    const future = await admit('PROJ-2');

    expect(future.agent.model.provider).toBe('second');
    expect(future.agent.thinkingLevel).toBe('off');

    await expectGeneralTaskDefaults(app);

    const defaults = await app.settings.update({
      revision: saved.revision,
      settings: { ...saved.settings, provider: undefined, model: undefined, thinkingLevel: 'low' },
    });

    const inherited = await admit('PROJ-3');

    expect(inherited.agent.model.provider).toBe('first');
    expect(inherited.agent.thinkingLevel).toBe('low');
    expect((await app.conversations.snapshot('PROJ-2')).agent).toEqual(future.agent);

    const invalid = await app.settings.update({
      revision: defaults.revision,
      settings: { ...defaults.settings, provider: 'unknown', model: 'absent' },
    });

    await expect(admit('PROJ-4')).rejects.toThrow('not registered');
    expect((await app.dashboard()).tickets).toHaveLength(4);
    expect(invalid.restartRequired).toBe(false);
    expect(() => parseSettings({ ...invalid.settings, thinkingLevel: 'turbo' })).toThrow();
  } finally {
    await app.close();
    await owner.close();
  }
});

it("starts the pickers from Pi's enabledModels until the owner chooses in Visor", async () => {
  const { owner, repository, app } = await openDefaultsApp(['first/*', 'third/c']);
  const listed = async () => (await app.models.availableModels()).models.map(({ id }) => id);

  try {
    expect(await listed()).toEqual(['a']);
    expect(await app.models.modelVisibility()).toMatchObject({
      models: [{ provider: 'first' }, { provider: 'second' }],
      chosen: { first: ['a'], second: [], third: ['c'] },
      source: 'pi',
    });

    // The first choice keeps what Pi's list chose for the other providers, even one not signed in
    // yet, so it starts narrowed once it is.
    expect(await app.models.setProviderModels({ provider: 'first', chosen: null })).toMatchObject({
      chosen: { second: [], third: ['c'] },
      source: 'visor',
    });
    expect(await listed()).toEqual(['a']);
    await app.models.setProviderModels({ provider: 'second', chosen: null });
    expect(await listed()).toEqual(['a', 'b']);
    expect(await repository.chosenModels.read()).toEqual({ third: ['c'] });

    await app.models.setProviderModels({ provider: 'first', chosen: [] });
    await app.models.setSettingsModelFavorite({ provider: 'second', modelId: 'b', favorite: true });

    const catalog = await app.models.availableModels();

    expect(catalog.models.map(({ id }) => id)).toEqual(['b']);
    expect(catalog.hidden?.map(({ id }) => id)).toEqual(['a']);
    expect(catalog.preferences).toEqual({ favorites: ['second/b'] });
    // A model left out can still run; the pickers only leave it out.
    expect(catalog.runnable).toEqual(['first/a', 'second/b']);
  } finally {
    await app.close();
    await owner.close();
  }
});

it('offers every model with a working login, favorites first, before any choice', async () => {
  const { owner, app } = await openDefaultsApp();

  try {
    expect(await app.models.modelVisibility()).toMatchObject({ chosen: {}, source: 'none' });
    await app.models.setSettingsModelFavorite({ provider: 'second', modelId: 'b', favorite: true });
    expect((await app.models.availableModels()).models.map(({ id }) => id)).toEqual(['b', 'a']);
  } finally {
    await app.close();
    await owner.close();
  }
});
