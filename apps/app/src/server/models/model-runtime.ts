import { join } from 'node:path';

import type { ModelThinkingLevel } from '@earendil-works/pi-ai';
import { createModels, getSupportedThinkingLevels } from '@earendil-works/pi-ai/models';
import type { Models, Provider } from '@earendil-works/pi-ai/models';
import type {
  CreateModelRuntimeOptions,
  ModelRuntime,
  SettingsManager,
} from '@earendil-works/pi-coding-agent';
import { getLogger } from '@logtape/logtape';
import { modelReference, ThinkingLevelSchema } from '@visor/shared/models/model-options';
import { identifier, isIdentifier } from '@visor/shared/models/model-preferences';
import { chooseThinkingLevel } from '@visor/shared/models/model-thinking';
import { JsonObjectSchema, parseOrThrow } from '@visor/shared/wire';
import * as z from 'zod/mini';

import type { GithubFetch } from '~/server/github/rest';
import type { Config } from '~/server/runtime/config';
import { piAgentDir } from '~/server/runtime/home';

import { createDiscoveryRuntime } from './discovery-runtime';
import { readSettingsJson } from './settings/global-settings-file';
import { bundledProviders, loadProviders } from './settings/package-providers';
import type { SettingsModelCatalog } from './settings/settings-catalog';
import type { ProviderUsageOptions } from './usage/provider-usage';

const logger = getLogger(['visor', 'models', 'runtime']);

type GlobalModelSettings = Pick<
  ReturnType<SettingsManager['getGlobalSettings']>,
  | 'defaultProvider'
  | 'defaultModel'
  | 'defaultThinkingLevel'
  | 'modelThinkingLevels'
  | 'enabledModels'
>;

export type PlanSignIns = Partial<Pick<ModelRuntime, 'isUsingSubscription'>>;

type ApplicationModelRuntime = Models & Pick<ModelRuntime, 'registerNativeProvider'> & PlanSignIns;

export type ApplicationModelsOptions = {
  readSettingsCatalog?: () => Promise<SettingsModelCatalog>;
  createRuntime?: (options: CreateModelRuntimeOptions) => Promise<ApplicationModelRuntime>;
  readGlobalSettings?: () => GlobalModelSettings;
  providerUsage?: Omit<ProviderUsageOptions, 'enabled' | 'executable'>;
  usageAccounts?: { file: string; github?: GithubFetch };
  onLateProviders?: () => void;
  givenProviders?: () => Promise<readonly Provider[]>;
};

export type ApplicationModels = {
  models: Models & PlanSignIns;
  initialModel?: { provider: string; modelId: string };
  initialThinkingLevel?: ModelThinkingLevel;
  configurationError?: string;
  globalDefaults?: GlobalModelSettings;
  packaged?: ReadonlySet<string>;
};

const loose = <S extends z.core.$ZodType>(schema: S) => z.catch(z.optional(schema), undefined);

const EnabledModelsSchema = loose(z.array(identifier(300)).check(z.maxLength(4096)));

const GlobalSettingsSchema = z.object({
  defaultProvider: loose(z.string()),
  defaultModel: loose(z.string()),
  defaultThinkingLevel: loose(ThinkingLevelSchema),
  modelThinkingLevels: z.optional(z.unknown()),
  enabledModels: EnabledModelsSchema,
});

const ThinkingLevelsSchema = JsonObjectSchema.check(
  z.refine((levels) => Object.keys(levels).length <= 4096),
);

export const readGlobalSettings = (): GlobalModelSettings => {
  const data = parseOrThrow(
    GlobalSettingsSchema,
    readSettingsJson(join(piAgentDir(), 'settings.json')) ?? {},
    () => new Error('Unable to read global Pi settings.'),
  );

  const levels =
    data.modelThinkingLevels === undefined
      ? {}
      : parseOrThrow(
          ThinkingLevelsSchema,
          data.modelThinkingLevels,
          () => new Error('Invalid model thinking levels.'),
        );

  const modelThinkingLevels = Object.fromEntries(
    Object.entries(levels).map(([key, value]) => [
      key,
      parseOrThrow(ThinkingLevelSchema, value, () => new Error('Invalid model thinking level.')),
    ]),
  );

  return {
    defaultProvider: data.defaultProvider,
    defaultModel: data.defaultModel,
    defaultThinkingLevel: data.defaultThinkingLevel,
    modelThinkingLevels,
    enabledModels: data.enabledModels,
  };
};

type ModelConfig = Pick<Config, 'provider' | 'model' | 'thinkingLevel'>;

export type ModelLoadPhase =
  'Pi runtime' | 'Pi packages' | 'Pi catalog' | 'Pi settings' | 'model check';

type TimePhase = <T>(phase: ModelLoadPhase, run: () => Promise<T> | T) => Promise<T>;

const untimed: TimePhase = async (_phase, run) => run();

// oxlint-disable-next-line visor/comments -- Pi resolves its default model at catalog load
// Pi's runtime with the providers its packages add, registered before the catalog loads so a
// package's provider can be Pi's default model too.
const loadRuntime = async (
  { createRuntime, onLateProviders, givenProviders }: ApplicationModelsOptions,
  time: TimePhase,
) => {
  const packaged = new Set<string>();

  const providers = async () => {
    if (givenProviders) return givenProviders();

    const loaded = await loadProviders(piAgentDir(), onLateProviders);
    const bundled = new Set((await bundledProviders()).map(({ id }) => id));

    for (const { id } of loaded) if (!bundled.has(id)) packaged.add(id);

    return loaded;
  };

  try {
    const models = createRuntime
      ? await time('Pi runtime', () =>
          createRuntime({ allowModelNetwork: false, refreshOnCreate: false }),
        )
      : await time('Pi runtime', () => createDiscoveryRuntime());

    if (!createRuntime || givenProviders) {
      for (const provider of await time('Pi packages', providers)) {
        models.registerNativeProvider(provider);
      }
    }

    await time('Pi catalog', () => models.refresh({ allowNetwork: false }));

    return { models, packaged };
  } catch (error) {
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
    logger.warn("Pi's global model settings couldn't be read: {error}", { error });

    if (!config.provider || !config.model) return undefined;

    return {};
  }
};

const availabilityError = async (
  models: ApplicationModelRuntime,
  provider: string,
  modelId: string,
) => {
  try {
    const available = await models.getAvailable(provider);

    if (!available.some((item) => item.id === modelId)) {
      return "The selected Pi model is unavailable. Configure that provider's credentials in Pi before starting a live run.";
    }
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

  if (!isIdentifier(provider, 100) || !isIdentifier(modelId, 200)) {
    return {
      configurationError:
        'Pick a model in Settings, or set a default provider and model in global Pi settings.',
    };
  }

  if (!models.getProvider(provider)) {
    return { configurationError: 'Unknown model provider. Pick a registered Pi provider.' };
  }

  const model = models.getModel(provider, modelId);

  if (!model) {
    return {
      configurationError: "Unknown model. Pick one from the provider's catalog.",
    };
  }

  const unavailable = await availabilityError(models, provider, modelId);

  if (unavailable) return { configurationError: unavailable };

  const levels = getSupportedThinkingLevels(model);

  if (!levels.length) {
    return { configurationError: 'The selected Pi model has no supported thinking levels.' };
  }

  const preferred =
    config.thinkingLevel ??
    defaults.modelThinkingLevels?.[modelReference(provider, modelId)] ??
    defaults.defaultThinkingLevel;

  const initialThinkingLevel = chooseThinkingLevel(levels, preferred);

  return { initialModel: { provider, modelId }, initialThinkingLevel };
};

export const createApplicationModels = async (
  config: ModelConfig,
  options: ApplicationModelsOptions = {},
  time: TimePhase = untimed,
): Promise<ApplicationModels> => {
  const loaded = await loadRuntime(options, time);

  if (!loaded) {
    return {
      models: createModels(),
      configurationError:
        'Unable to initialize the Pi model runtime. Check your local Pi provider configuration.',
    };
  }

  const { models, packaged } = loaded;
  const defaults = await time('Pi settings', () => readDefaults(config, options));

  if (!defaults) {
    return {
      models,
      packaged,
      configurationError: 'Unable to read global Pi model defaults. Pick a model in Settings.',
    };
  }

  return {
    models,
    packaged,
    globalDefaults: defaults,
    ...(await time('model check', () => selectModel(config, models, defaults))),
  };
};
