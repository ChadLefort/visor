import { expect, it, mock, spyOn } from 'bun:test';

import type { CredentialStore, Provider } from '@earendil-works/pi-ai';
import {
  createModels,
  type ModelsRefreshOptions,
  type RefreshModelsContext,
} from '@earendil-works/pi-ai/models';
import { fauxProvider } from '@earendil-works/pi-ai/providers/faux';
import { type CreateModelRuntimeOptions } from '@earendil-works/pi-coding-agent';

import { createApplicationModels } from './model-runtime';
import * as picker from './settings/model-preferences';

const scriptedProvider = (id: string, available = true) => {
  const faux = fauxProvider({
    provider: id,
    models: [{ id: 'fixture', reasoning: true }],
    tokensPerSecond: Infinity,
  });

  const check = mock(async () => (available ? { type: 'api_key' as const } : undefined));

  const resolve = mock(async () => {
    throw new Error('Catalog access must not resolve request credentials.');
  });

  const provider: Provider = {
    ...faux.provider,
    auth: { apiKey: { name: 'Scripted auth', check, resolve } },
  };

  return { ...faux, provider, check, resolve };
};

const fixture = (credentials?: CredentialStore) => {
  const first = scriptedProvider('first');
  const second = scriptedProvider('second');

  const models = createModels({
    credentials,
    authContext: { env: async () => undefined, fileExists: async () => false },
  });

  models.setProvider(first.provider);
  models.setProvider(second.provider);

  const runtime = Object.assign(models, {
    registerNativeProvider: (provider: Provider) => models.setProvider(provider),
  });

  const createRuntime = mock(async (_options: CreateModelRuntimeOptions) => runtime);

  const readGlobalSettings = mock(() => ({
    defaultProvider: 'second',
    defaultModel: 'fixture',
    defaultThinkingLevel: 'high' as const,
  }));

  return {
    models,
    first,
    second,
    options: { createRuntime, readGlobalSettings },
  };
};

it('derives picker filters only from injected global settings, without reading real profile/favorite files', async () => {
  const read = spyOn(picker, 'readPiPickerPreferences').mockImplementation(() => {
    throw new Error('Real preferences must not be read');
  });

  try {
    const { options } = fixture();

    const result = await createApplicationModels(
      {},
      {
        ...options,
        readGlobalSettings: () => ({
          defaultProvider: 'second',
          defaultModel: 'fixture',
          modelSwitcher: { includeModels: { first: [], second: ['fixture'] } },
        }),
      },
    );

    expect(result.pickerPreferences).toEqual({
      profile: 'personal',
      includeModels: { first: [], second: ['fixture'] },
      favorites: [],
      filter: 'pi-model-switcher',
    });
    expect(read).not.toHaveBeenCalled();
    expect(result.initialModel).toEqual({ provider: 'second', modelId: 'fixture' });
  } finally {
    read.mockRestore();
  }
});

it('supports an explicit profile preference reader and leaves model defaults unchanged on malformed picker data', async () => {
  const { options } = fixture();

  const readPickerPreferences = mock(() => ({
    ...picker.pickerPreferencesFromSettings(undefined),
    profile: 'work' as const,
    favorites: ['unknown/retained'],
  }));

  const result = await createApplicationModels({}, { ...options, readPickerPreferences });

  expect(result.pickerPreferences?.profile).toBe('work');
  expect(readPickerPreferences).toHaveBeenCalledTimes(1);

  const bad = await createApplicationModels(
    {},
    {
      ...options,
      readGlobalSettings: () => ({
        defaultProvider: 'second',
        defaultModel: 'fixture',
        modelSwitcher: { includeModels: { second: 'bad' } },
      }),
    },
  );

  expect(bad.initialModel).toEqual({ provider: 'second', modelId: 'fixture' });
  expect(bad.pickerPreferencesError).toContain('Pi model picker preferences are unavailable');
  expect(bad.pickerPreferences).toBeUndefined();
});

it('uses global Pi defaults across providers without network refresh or requests', async () => {
  const { options, first, second } = fixture();
  const result = await createApplicationModels({}, options);

  expect(options.createRuntime).toHaveBeenCalledWith({
    allowModelNetwork: false,
    refreshOnCreate: false,
  });
  expect(result.configurationError).toBeUndefined();
  expect(result.initialModel).toEqual({ provider: 'second', modelId: 'fixture' });
  expect(result.initialThinkingLevel).toBe('high');
  expect(result.models.getProviders().map((provider) => provider.id)).toEqual(['first', 'second']);
  expect(first.check).not.toHaveBeenCalled();
  expect(second.check).toHaveBeenCalledTimes(1);
  expect(first.resolve).not.toHaveBeenCalled();
  expect(second.resolve).not.toHaveBeenCalled();
  expect(first.state.callCount + second.state.callCount).toBe(0);
});

const offlineCredentials: CredentialStore = {
  read: async (provider) =>
    provider === 'first'
      ? { type: 'oauth', access: 'expired-fake-access', refresh: 'fake-refresh', expires: 0 }
      : undefined,
  list: async () => [{ providerId: 'first', type: 'oauth' }],
  modify: async () => {
    throw new Error('Offline initialization must not modify credentials');
  },
  delete: async () => {
    throw new Error('Offline initialization must not delete credentials');
  },
};

it('restores cached dynamic catalogs without a network catalog request', async () => {
  const { models, options, first } = fixture(offlineCredentials);
  const refresh = models.refresh.bind(models);
  const refreshCatalogs = mock((options?: ModelsRefreshOptions) => refresh(options));

  Object.assign(models, { refresh: refreshCatalogs });

  const refreshOAuth = mock(async () => {
    throw new Error('Offline initialization must not refresh OAuth');
  });

  const toAuth = mock(async () => {
    throw new Error('Offline initialization must not resolve request auth');
  });

  let restored = false;

  const refreshModels = mock(async (context: RefreshModelsContext) => {
    expect(context.allowNetwork).toBe(false);
    await context.publish({
      update: () => {
        restored = true;
      },
    });
  });

  models.setProvider({
    ...first.provider,
    getModels: () => (restored ? first.models : []),
    refreshModels,
    auth: {
      oauth: {
        name: 'Offline fake OAuth',
        login: async () => {
          throw new Error('Offline initialization must not log in');
        },
        refresh: refreshOAuth,
        toAuth,
      },
    },
  });

  const result = await createApplicationModels({ provider: 'first', model: 'fixture' }, options);

  expect(refreshCatalogs).toHaveBeenCalledWith({ allowNetwork: false });
  expect(refreshModels).toHaveBeenCalledTimes(1);
  expect(refreshOAuth).not.toHaveBeenCalled();
  expect(toAuth).not.toHaveBeenCalled();
  expect(result.configurationError).toBeUndefined();
  expect(result.initialModel).toEqual({ provider: 'first', modelId: 'fixture' });
  expect(first.resolve).not.toHaveBeenCalled();
  expect(first.state.callCount).toBe(0);
});

it('honors explicit selection and per-model global thinking preferences', async () => {
  const { options } = fixture();

  const result = await createApplicationModels(
    { provider: 'first', model: 'fixture' },
    {
      ...options,
      readGlobalSettings: () => ({
        defaultProvider: 'second',
        defaultModel: 'fixture',
        defaultThinkingLevel: 'low',
        modelThinkingLevels: { 'first/fixture': 'medium' },
      }),
    },
  );

  expect(result.initialModel).toEqual({ provider: 'first', modelId: 'fixture' });
  expect(result.initialThinkingLevel).toBe('medium');
});

it('lets an explicit model use the global provider without changing providers', async () => {
  const { options } = fixture();

  const result = await createApplicationModels({ model: 'fixture' }, options);

  expect(result.initialModel).toEqual({ provider: 'second', modelId: 'fixture' });
});

it('rejects a model with no supported thinking levels', async () => {
  const { options, models, first } = fixture();

  models.setProvider({
    ...first.provider,
    getModels: () =>
      first.models.map((model) => ({
        ...model,
        thinkingLevelMap: {
          off: null,
          minimal: null,
          low: null,
          medium: null,
          high: null,
          xhigh: null,
          max: null,
        },
      })),
  });

  const result = await createApplicationModels({ provider: 'first', model: 'fixture' }, options);

  expect(result.initialModel).toBeUndefined();
  expect(result.configurationError).toContain('no supported thinking levels');
});

it('falls back only to a supported thinking level', async () => {
  const { options } = fixture();

  const result = await createApplicationModels(
    {},
    {
      ...options,
      readGlobalSettings: () => ({
        defaultProvider: 'first',
        defaultModel: 'fixture',
        defaultThinkingLevel: 'max',
      }),
    },
  );

  expect(result.initialThinkingLevel).toBe('off');
});

it("never reuses another provider's default model or picks an arbitrary paid provider", async () => {
  const { options } = fixture();

  const changedProvider = await createApplicationModels({ provider: 'first' }, options);

  const noDefaults = await createApplicationModels(
    {},
    { ...options, readGlobalSettings: () => ({}) },
  );

  for (const result of [changedProvider, noDefaults]) {
    expect(result.initialModel).toBeUndefined();
    expect(result.configurationError).toContain('Pick a model in Settings, or set a default');
  }
});

it.each([
  ['missing', 'fixture', 'Unknown model provider'],
  ['first', 'missing', 'Unknown model.'],
])('reports invalid live model selection %s/%s', async (provider, model, message) => {
  const { options } = fixture();

  const result = await createApplicationModels({ provider, model }, options);

  expect(result.initialModel).toBeUndefined();
  expect(result.configurationError).toContain(message);
});

it('does not echo raw provider or model configuration in startup errors', async () => {
  const { options } = fixture();

  const unknownProvider = await createApplicationModels(
    { provider: 'private-provider-fixture', model: 'fixture' },
    options,
  );

  const unknownModel = await createApplicationModels(
    { provider: 'first', model: 'private-model-fixture' },
    options,
  );

  expect(unknownProvider.configurationError).toContain('Unknown model provider');
  expect(unknownProvider.configurationError).not.toContain('private-provider-fixture');
  expect(unknownModel.configurationError).toContain('Unknown model.');
  expect(unknownModel.configurationError).not.toContain('private-model-fixture');
});

it('rejects missing auth while leaving the model catalog readable', async () => {
  const { options, models } = fixture();
  const unavailable = scriptedProvider('first', false);

  models.setProvider(unavailable.provider);

  const result = await createApplicationModels({ provider: 'first', model: 'fixture' }, options);

  expect(result.initialModel).toBeUndefined();
  expect(result.configurationError).toContain('is unavailable');
  expect(result.models.getModel('first', 'fixture')).toBeDefined();
  expect(unavailable.resolve).not.toHaveBeenCalled();
});

it('does not leak credential-store or runtime errors', async () => {
  const { options, models, first } = fixture();

  models.setProvider({
    ...first.provider,
    auth: {
      apiKey: {
        name: 'Broken fixture',
        resolve: async () => {
          throw new Error('secret fixture token');
        },
      },
    },
  });

  const brokenAuth = await createApplicationModels(
    { provider: 'first', model: 'fixture' },
    options,
  );

  const brokenRuntime = await createApplicationModels(
    {},
    {
      createRuntime: async () => {
        throw new Error('secret fixture token');
      },
    },
  );

  expect(brokenAuth.configurationError).toContain('Unable to check Pi credentials');
  expect(brokenRuntime.configurationError).toContain('Unable to initialize');
  expect(
    JSON.stringify([brokenAuth.configurationError, brokenRuntime.configurationError]),
  ).not.toContain('secret fixture token');
  expect(brokenRuntime.models.getProviders()).toEqual([]);
});

it('allows explicit selection if global defaults cannot be read', async () => {
  const { options } = fixture();

  const unavailableSettings = {
    ...options,
    readGlobalSettings: () => {
      throw new Error('Unreadable settings');
    },
  };

  const explicit = await createApplicationModels(
    { provider: 'first', model: 'fixture' },
    unavailableSettings,
  );

  const implicit = await createApplicationModels({}, unavailableSettings);

  expect(explicit.initialModel).toEqual({ provider: 'first', modelId: 'fixture' });
  expect(implicit.configurationError).toContain(
    'Unable to read global Pi model defaults. Pick a model in Settings.',
  );
});
