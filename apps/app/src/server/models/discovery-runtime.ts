import { lazyStream } from '@earendil-works/pi-ai';
import type { Models, Provider } from '@earendil-works/pi-ai';
import type { ModelRuntime } from '@earendil-works/pi-coding-agent';
import { getLogger } from '@logtape/logtape';

import { createDiscoveryCredentials, createDiscoveryModelsStore } from './discovery-storage';

const logger = getLogger(['visor', 'models', 'discovery-runtime']);

type RequestRuntime = {
  providers: Map<string, Provider>;
  runtime?: Promise<ModelRuntime>;
};

type ExecutionModels = Pick<
  Models,
  | 'stream'
  | 'complete'
  | 'streamSimple'
  | 'completeSimple'
  | 'streamDeferred'
  | 'fetchDeferred'
  | 'cancelDeferred'
  | 'generateImages'
  | 'classify'
>;

const requestRuntime = (state: RequestRuntime, options?: { signal?: AbortSignal }) => {
  options?.signal?.throwIfAborted();
  // Settings and catalog reads never construct the SDK's writable auth store.
  state.runtime ??= import('@earendil-works/pi-coding-agent')
    .then(({ ModelRuntime }) =>
      ModelRuntime.create({
        // oxlint-disable-next-line visor/comments -- a Pi provider keeps the models of the runtime that loaded its catalog last
        modelsStore: createDiscoveryModelsStore(),
        allowModelNetwork: false,
        refreshOnCreate: false,
      }),
    )
    .then((runtime) => {
      for (const provider of state.providers.values()) runtime.registerNativeProvider(provider);

      return runtime;
    })
    .catch((error: unknown) => {
      state.runtime = undefined;
      throw error;
    });

  return state.runtime;
};

const executionModels = (state: RequestRuntime): ExecutionModels => {
  const execution = (options?: { signal?: AbortSignal }) => requestRuntime(state, options);

  return {
    stream: (model, context, options) =>
      lazyStream(model, async () => (await execution(options)).stream(model, context, options)),
    complete: async (model, context, options) =>
      (await execution(options)).complete(model, context, options),
    streamSimple: (model, context, options) =>
      lazyStream(model, async () =>
        (await execution(options)).streamSimple(model, context, options),
      ),
    completeSimple: async (model, context, options) =>
      (await execution(options)).completeSimple(model, context, options),
    streamDeferred: (model, handle, options) =>
      lazyStream(model, async () =>
        (await execution(options)).streamDeferred(model, handle, options),
      ),
    fetchDeferred: async (model, handle, options) =>
      (await execution(options)).fetchDeferred(model, handle, options),
    cancelDeferred: async (model, handle, options) =>
      (await execution(options)).cancelDeferred(model, handle, options),
    generateImages: async (model, context, options) =>
      (await execution(options)).generateImages(model, context, options),
    classify: async (model, context, options) =>
      (await execution(options)).classify(model, context, options),
  };
};

export const createDiscoveryRuntime = async () => {
  const { ModelRuntime } = await import('@earendil-works/pi-coding-agent');

  const catalog = await ModelRuntime.create({
    credentials: createDiscoveryCredentials(),
    modelsStore: createDiscoveryModelsStore(),
    allowModelNetwork: false,
    refreshOnCreate: false,
  });

  const state: RequestRuntime = { providers: new Map() };

  const models: Models & Pick<ModelRuntime, 'registerNativeProvider' | 'isUsingSubscription'> = {
    registerNativeProvider: (provider) => {
      state.providers.set(provider.id, provider);
      catalog.registerNativeProvider(provider);

      if (state.runtime) {
        void state.runtime
          .then((runtime) => runtime.registerNativeProvider(provider))
          .catch(() => {
            logger.warning('A native model provider could not reach the execution runtime.');
          });
      }
    },
    getProviders: catalog.getProviders.bind(catalog),
    getProvider: catalog.getProvider.bind(catalog),
    getModels: catalog.getModels.bind(catalog),
    getModel: catalog.getModel.bind(catalog),
    getModelsOfType: catalog.getModelsOfType.bind(catalog),
    getModelOfType: catalog.getModelOfType.bind(catalog),
    getAllModels: catalog.getAllModels.bind(catalog),
    getAvailable: catalog.getAvailable.bind(catalog),
    getAvailableOfType: catalog.getAvailableOfType.bind(catalog),
    getAllAvailable: catalog.getAllAvailable.bind(catalog),
    checkAuth: catalog.checkAuth.bind(catalog),
    isUsingSubscription: catalog.isUsingSubscription.bind(catalog),
    refresh: (options) => catalog.refresh({ ...options, allowNetwork: false }),
    getAuth: async () => {
      throw new Error('Request credentials are available only during model execution.');
    },
    login: async () => {
      throw new Error('Configure provider login in Pi.');
    },
    logout: async () => {
      throw new Error('Configure provider login in Pi.');
    },
    ...executionModels(state),
  };

  return models;
};
