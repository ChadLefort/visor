import { join } from 'node:path';

import type { ModelThinkingLevel } from '@earendil-works/pi-ai';
import {
  createModels,
  getSupportedThinkingLevels,
  type Models,
} from '@earendil-works/pi-ai/models';
import {
  type CreateModelRuntimeOptions,
  getAgentDir,
  type ModelRuntime,
  type SettingsManager,
} from '@earendil-works/pi-coding-agent';
import { getLogger } from '@logtape/logtape';
import { isRecord } from '@visor/shared/json-shape';
import { isIdentifier } from '@visor/shared/models/model-preferences';
import { chooseThinkingLevel } from '@visor/shared/models/model-thinking';
import { THINKING_LEVELS } from '@visor/shared/types';

import type { Config } from '@/server/runtime/config';

import { createDiscoveryRuntime } from './discovery-runtime';
import { readSettingsJson } from './settings/global-settings-file';
import {
  type PickerPreferences,
  pickerPreferencesFromSettings,
  readPiPickerPreferences,
} from './settings/model-preferences';
import { loadPackageProviders } from './settings/package-providers';
import type { SettingsModelCatalog } from './settings/settings-catalog';
import type { ProviderUsageOptions } from './usage/provider-usage';

const logger = getLogger(['visor', 'models', 'runtime']);

type GlobalModelSettings = Pick<
  ReturnType<SettingsManager['getGlobalSettings']>,
  'defaultProvider' | 'defaultModel' | 'defaultThinkingLevel' | 'modelThinkingLevels'
> & { modelSwitcher?: unknown };

type ApplicationModelRuntime = Models & Pick<ModelRuntime, 'registerNativeProvider'>;

export type ApplicationModelsOptions = {
  /** A stand-in for Visor's own CLI, which reads usage. */
  cliExecutable?: string;
  readSettingsCatalog?: () => Promise<SettingsModelCatalog>;
  createRuntime?: (options: CreateModelRuntimeOptions) => Promise<ApplicationModelRuntime>;
  readGlobalSettings?: () => GlobalModelSettings;
  readPickerPreferences?: (settings: GlobalModelSettings) => PickerPreferences;
  providerUsage?: Omit<ProviderUsageOptions, 'enabled' | 'executable'>;
};

export type ApplicationModels = {
  models: Models;
  initialModel?: { provider: string; modelId: string };
  initialThinkingLevel?: ModelThinkingLevel;
  configurationError?: string;
  pickerPreferences?: PickerPreferences;
  pickerPreferencesError?: string;
  globalDefaults?: GlobalModelSettings;
};

const thinkingLevel = (value: unknown): value is ModelThinkingLevel =>
  THINKING_LEVELS.some((level) => level === value);

export const readGlobalSettings = (): GlobalModelSettings => {
  const data = readSettingsJson(join(getAgentDir(), 'settings.json')) ?? {};

  if (!isRecord(data)) throw new Error('Unable to read global Pi settings.');

  const modelThinkingLevels: Record<string, ModelThinkingLevel> = Object.create(null);

  if (data.modelThinkingLevels !== undefined) {
    if (!isRecord(data.modelThinkingLevels) || Object.keys(data.modelThinkingLevels).length > 4096)
      throw new Error('Invalid model thinking levels.');

    for (const [key, value] of Object.entries(data.modelThinkingLevels)) {
      if (!thinkingLevel(value)) throw new Error('Invalid model thinking level.');

      modelThinkingLevels[key] = value;
    }
  }

  return {
    defaultProvider: typeof data.defaultProvider === 'string' ? data.defaultProvider : undefined,
    defaultModel: typeof data.defaultModel === 'string' ? data.defaultModel : undefined,
    defaultThinkingLevel: thinkingLevel(data.defaultThinkingLevel)
      ? data.defaultThinkingLevel
      : undefined,
    modelThinkingLevels,
    modelSwitcher: data.modelSwitcher,
  };
};

type ModelConfig = Pick<Config, 'provider' | 'model' | 'thinkingLevel'>;

/** How long each part of loading Pi's models took, for the startup log. */
export type ModelLoadPhase =
  'Pi runtime' | 'Pi packages' | 'Pi catalog' | 'Pi settings' | 'model check';

type TimePhase = <T>(phase: ModelLoadPhase, run: () => Promise<T> | T) => Promise<T>;

const untimed: TimePhase = async (_phase, run) => run();

const loadRuntime = async (options: ApplicationModelsOptions, time: TimePhase) => {
  try {
    const models = await time('Pi runtime', () =>
      options.createRuntime
        ? options.createRuntime({ allowModelNetwork: false, refreshOnCreate: false })
        : createDiscoveryRuntime(),
    );

    // Before the catalog loads, so a package's provider can be Pi's default model too.
    if (!options.createRuntime)
      for (const provider of await time('Pi packages', () => loadPackageProviders()))
        models.registerNativeProvider(provider);

    // Restore cached dynamic catalogs without refreshing OAuth or contacting providers.
    await time('Pi catalog', () => models.refresh({ allowNetwork: false }));

    return models;
  } catch (error) {
    // Setup remains available when an optional cached model catalog cannot load.
    logger.warn("Pi's model catalog couldn't load: {error}", { error });

    return undefined;
  }
};

const readDefaults = (
  config: ModelConfig,
  options: ApplicationModelsOptions,
): GlobalModelSettings | undefined => {
  try {
    return (options.readGlobalSettings ?? readGlobalSettings)();
  } catch (error) {
    // An explicit configured model can start without optional global defaults.
    logger.warn("Pi's global model settings couldn't be read: {error}", { error });

    if (!config.provider || !config.model) return undefined;

    return {};
  }
};

const loadPickerPreferences = (
  options: ApplicationModelsOptions,
  defaults: GlobalModelSettings,
) => {
  if (options.readPickerPreferences) return options.readPickerPreferences(defaults);

  if (options.createRuntime || options.readGlobalSettings)
    return pickerPreferencesFromSettings(defaults.modelSwitcher);

  return readPiPickerPreferences({ modelSwitcher: defaults.modelSwitcher });
};

const readPicker = (options: ApplicationModelsOptions, defaults: GlobalModelSettings) => {
  let pickerPreferences: PickerPreferences | undefined;
  let pickerPreferencesError: string | undefined;

  try {
    const loaded = loadPickerPreferences(options, defaults);

    pickerPreferences = {
      ...loaded,
      favorites: [...loaded.favorites],
      includeModels: Object.fromEntries(
        Object.entries(loaded.includeModels).map(([provider, ids]) => [provider, [...ids]]),
      ),
    };
  } catch (error) {
    logger.warn("Pi's model picker preferences couldn't be read: {error}", { error });
    pickerPreferencesError =
      'Pi model picker preferences are unavailable. Check the global model-switcher settings.';
  }

  return { pickerPreferences, pickerPreferencesError, globalDefaults: defaults };
};

const availabilityError = async (
  models: ApplicationModelRuntime,
  provider: string,
  modelId: string,
) => {
  try {
    const available = await models.getAvailable(provider);

    if (!available.some((item) => item.id === modelId))
      return "The selected Pi model is unavailable. Configure that provider's credentials in Pi before starting a live run.";
  } catch (error) {
    logger.warn("Pi's credentials couldn't be checked: {error}", { error });

    return 'Unable to check Pi credentials. Check the local Pi credential store before starting a live run.';
  }

  return undefined;
};

const selectModel = async (
  config: ModelConfig,
  models: ApplicationModelRuntime,
  defaults: GlobalModelSettings,
) => {
  const provider = config.provider ?? defaults.defaultProvider;

  const modelId =
    config.model ?? (provider === defaults.defaultProvider ? defaults.defaultModel : undefined);

  if (!isIdentifier(provider, 100) || !isIdentifier(modelId, 200))
    return {
      configurationError:
        'Pick a model in Settings, or set a default provider and model in global Pi settings.',
    };

  if (!models.getProvider(provider))
    return { configurationError: 'Unknown model provider. Pick a registered Pi provider.' };

  const model = models.getModel(provider, modelId);

  if (!model)
    return {
      configurationError: "Unknown model. Pick one from the provider's catalog.",
    };

  const unavailable = await availabilityError(models, provider, modelId);

  if (unavailable) return { configurationError: unavailable };

  const levels = getSupportedThinkingLevels(model);

  if (!levels.length)
    return { configurationError: 'The selected Pi model has no supported thinking levels.' };

  const preferred =
    config.thinkingLevel ??
    defaults.modelThinkingLevels?.[`${provider}/${modelId}`] ??
    defaults.defaultThinkingLevel;

  const initialThinkingLevel = chooseThinkingLevel(levels, preferred);

  return { initialModel: { provider, modelId }, initialThinkingLevel };
};

export const createApplicationModels = async (
  config: ModelConfig,
  options: ApplicationModelsOptions = {},
  time: TimePhase = untimed,
): Promise<ApplicationModels> => {
  const models = await loadRuntime(options, time);

  if (!models)
    return {
      models: createModels(),
      configurationError:
        'Unable to initialize the Pi model runtime. Check your local Pi provider configuration.',
    };

  // Pi's settings are read once for its defaults and picker alike.
  const defaults = await time('Pi settings', () => readDefaults(config, options));

  if (!defaults)
    return {
      models,
      configurationError: 'Unable to read global Pi model defaults. Pick a model in Settings.',
    };

  const picker = await time('Pi settings', () => readPicker(options, defaults));

  return {
    models,
    ...picker,
    ...(await time('model check', () => selectModel(config, models, defaults))),
  };
};
