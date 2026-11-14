import { chooseThinkingLevel } from '@visor/shared/models/model-thinking';
import { WorkflowControlError } from '@visor/shared/responses';
import type { SettingsValues } from '@visor/shared/settings';
import type { AgentSettings } from '@visor/shared/types';

import { gateImageTool } from '@/server/images/availability';
import { modelOption } from '@/server/models/agent';
import { type FastMode } from '@/server/models/fast-mode';
import {
  type ApplicationModels,
  type ApplicationModelsOptions,
  createApplicationModels,
} from '@/server/models/model-runtime';
import { logResponsePhases } from '@/server/models/response-phases';
import { guardStalls } from '@/server/models/stall-guard';
import type { Config } from '@/server/runtime/config';

// The owner's default model: the one saved in Settings, else Pi's own.
const defaultModel = ({ globalDefaults }: ApplicationModels, saved: SettingsValues) => {
  const provider = saved.provider ?? globalDefaults?.defaultProvider;

  const modelId =
    saved.model ??
    (provider === globalDefaults?.defaultProvider ? globalDefaults?.defaultModel : undefined);

  return { provider, modelId };
};

const resolveInitialAgentSettings = async (
  loaded: ApplicationModels,
  saved: SettingsValues,
  availableModels: (provider?: string) => ReturnType<ApplicationModels['models']['getAvailable']>,
): Promise<AgentSettings> => {
  const { models, globalDefaults } = loaded;
  const { provider, modelId } = defaultModel(loaded, saved);

  if (!provider || !modelId)
    throw new WorkflowControlError(
      'unavailable',
      'Configure an available live Pi model before starting a task.',
    );

  const registered = models.getModel(provider, modelId);

  if (!registered)
    throw new WorkflowControlError('unavailable', 'The configured model is not registered.');

  if (!(await availableModels(provider)).some((model) => model.id === modelId))
    throw new WorkflowControlError(
      'unavailable',
      'The configured model is unavailable. Configure its credentials in Pi.',
    );

  const levels = modelOption(registered).thinkingLevels;

  const preferred =
    saved.thinkingLevel ??
    globalDefaults?.modelThinkingLevels?.[`${provider}/${modelId}`] ??
    globalDefaults?.defaultThinkingLevel;

  const thinkingLevel = chooseThinkingLevel(levels, preferred);

  if (thinkingLevel === undefined)
    throw new Error('The configured model has no supported thinking levels.');

  const fast = saved.fastMode;

  return { provider, modelId, thinkingLevel, ...(fast ? { fast } : {}) };
};

type LoadedModels = Awaited<ReturnType<typeof createApplicationModels>>;

// Pi's runtime and defaults loaded, though the default model may be gone. Starting work checks
// that model again, so the pickers still offer every other model with a working login.
const runtimeLoaded = (loaded: LoadedModels) => Boolean(loaded.globalDefaults);

const reloadModels = async (
  config: Config,
  modelOptions: ApplicationModelsOptions | undefined,
  saved: SettingsValues,
) => {
  const loaded = await createApplicationModels(
    { ...config, provider: saved.provider, model: saved.model, thinkingLevel: saved.thinkingLevel },
    modelOptions,
  );

  if (!runtimeLoaded(loaded))
    throw new WorkflowControlError(
      'unavailable',
      loaded.configurationError ?? 'Unable to read global Pi model defaults.',
    );

  return loaded;
};

const checkAvailableModels = async (models: LoadedModels['models'], provider?: string) => {
  try {
    return await models.getAvailable(provider);
  } catch (error) {
    throw new Error(
      'Model availability could not be checked. Check the configured provider credentials.',
      { cause: error },
    );
  }
};

export const createApplicationModelState = async (
  config: Config,
  modelOptions: ApplicationModelsOptions | undefined,
  readSettings: () => Promise<SettingsValues>,
) => {
  const initialModels = await createApplicationModels(config, modelOptions);

  // Replaced whole as Pi's models reload, so nothing from the last load lingers.
  const current = { loaded: initialModels, initialized: runtimeLoaded(initialModels) };

  const runtimeModels = new Proxy(initialModels.models, {
    get: (_target, property) => {
      const { models } = current.loaded;
      const value: unknown = Reflect.get(models, property);

      return typeof value === 'function' ? value.bind(models) : value;
    },
  });

  const initialize = async () => {
    if (current.initialized) return;

    current.loaded = await reloadModels(config, modelOptions, await readSettings());
    current.initialized = true;
  };

  const availableModels = async (provider?: string) =>
    checkAvailableModels(current.loaded.models, provider);

  return {
    runtimeModels,
    initialize,
    availableModels,
    /** The default model's provider and id, whether or not it can run. */
    defaultModel: async () => {
      const { provider, modelId } = defaultModel(current.loaded, await readSettings());

      return provider && modelId ? { provider, modelId } : undefined;
    },
    initialAgentSettings: async (captured?: SettingsValues) =>
      resolveInitialAgentSettings(
        current.loaded,
        captured ?? (await readSettings()),
        availableModels,
      ),
    get models() {
      return current.loaded.models;
    },
    get initialized() {
      return current.initialized;
    },
    get preferences() {
      return current.loaded.pickerPreferences;
    },
    get preferencesError() {
      return current.loaded.pickerPreferencesError;
    },
  };
};

export type ApplicationModelState = Awaited<ReturnType<typeof createApplicationModelState>>;

/**
 * The models the Harness streams from. Each layer changes only `streamSimple` and passes the rest
 * through, from the outside in:
 *
 * 1. The phase log times each response from its request, around everything else.
 * 2. The stall guard ends a stream whose fetch goes quiet, around everything else the stream does.
 * 3. The image gate drops `generate_image` from a request while no image login exists.
 * 4. Fast mode asks for the fast tier on the payload of a fast conversation's request.
 * 5. The runtime models, which follow Pi's models as they reload, so every layer sees the reload.
 */
export const harnessModels = (state: ApplicationModelState, fast: Pick<FastMode, 'models'>) =>
  logResponsePhases(guardStalls(gateImageTool(fast.models(state.runtimeModels))));
