import { expect, it, mock } from 'bun:test';

import type { CredentialStore, Provider } from '@earendil-works/pi-ai';
import { createModels } from '@earendil-works/pi-ai/models';
import type { ModelsRefreshOptions, RefreshModelsContext } from '@earendil-works/pi-ai/models';
import { fauxProvider } from '@earendil-works/pi-ai/providers/faux';
import type { CreateModelRuntimeOptions } from '@earendil-works/pi-coding-agent';

import { createApplicationModels } from './model-runtime';

const scriptedProvider = (id: string) => {
  const faux = fauxProvider({
    provider: id,
    models: [{ id: 'fixture', reasoning: true }],
    tokensPerSecond: Infinity,
  });

  const check = mock(async () => ({ type: 'api_key' as const }));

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

it("keeps Pi's enabledModels with its defaults, for the pickers' starting choice", async () => {
  const { options } = fixture();

  const result = await createApplicationModels(
    {},
    {
      ...options,
      readGlobalSettings: () => ({
        defaultProvider: 'second',
        defaultModel: 'fixture',
        enabledModels: ['second/*'],
      }),
    },
  );

  expect(result.globalDefaults?.enabledModels).toEqual(['second/*']);
});

it('uses global Pi defaults across providers without network refresh or requests', async () => {
  const { options, first, second } = fixture();
  const result = await createApplicationModels({}, options);

  expect(options.createRuntime).toHaveBeenCalledWith({
    allowModelNetwork: false,
    refreshOnCreate: false,
  });
  expect(result.configurationError).toBeUndefined();
  expect(result.globalDefaults).toEqual({
    defaultProvider: 'second',
    defaultModel: 'fixture',
    defaultThinkingLevel: 'high',
  });
  expect(result.models.getProviders().map((provider) => provider.id)).toEqual(['first', 'second']);
  expect(first.check).not.toHaveBeenCalled();
  expect(second.check).not.toHaveBeenCalled();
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
  expect(result.models.getModel('first', 'fixture')).toBeDefined();
  expect(first.resolve).not.toHaveBeenCalled();
  expect(first.state.callCount).toBe(0);
});

it('does not leak runtime errors', async () => {
  const result = await createApplicationModels(
    {},
    {
      createRuntime: async () => {
        throw new Error('secret fixture token');
      },
    },
  );

  expect(result.configurationError).toContain('Unable to initialize');
  expect(result.configurationError).not.toContain('secret fixture token');
  expect(result.models.getProviders()).toEqual([]);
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

  expect(explicit.globalDefaults).toEqual({});
  expect(explicit.configurationError).toBeUndefined();
  expect(implicit.configurationError).toContain(
    'Unable to read global Pi model defaults. Pick a model in Settings.',
  );
});
