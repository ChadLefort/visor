import { join } from 'node:path';

import type { Api, Model } from '@earendil-works/pi-ai';
import { getSupportedThinkingLevels } from '@earendil-works/pi-ai/models';
import { getAgentDir, ModelRuntime } from '@earendil-works/pi-coding-agent';
import { isRecord } from '@visor/shared/json-shape';
import { isIdentifier } from '@visor/shared/models/model-preferences';
import { type ModelOption, THINKING_LEVELS } from '@visor/shared/types';

import { listedProvider, modelOption } from '../agent';
import { readPiJson } from './global-settings-file';
import { type PickerPreferences, readPiPickerPreferences } from './model-preferences';
import { loadPackageProviders } from './package-providers';

export type SettingsModelCatalog = { models: ModelOption[]; preferences: PickerPreferences };

const unavailable = () => new Error('Pi configured model metadata is unavailable.');

const capabilitiesUnavailable = () =>
  new Error('Pi configured model capabilities are unavailable.');

// Definitions plus overrides of models that already exist, all as raw entries to validate.
const providerEntries = (
  provider: string,
  config: Record<string, unknown>,
  known: Map<string, Model<Api>>,
) => {
  const definitions = config.models === undefined ? [] : config.models;
  const overrides = config.modelOverrides === undefined ? {} : config.modelOverrides;

  if (
    !Array.isArray(definitions) ||
    definitions.length > 4096 ||
    !isRecord(overrides) ||
    Object.keys(overrides).length > 4096
  )
    throw unavailable();

  const entries: unknown[] = [...definitions];

  const definedIds = new Set(
    definitions.flatMap((model) =>
      isRecord(model) && typeof model.id === 'string' ? [model.id] : [],
    ),
  );

  for (const [id, override] of Object.entries(overrides)) {
    if (!isIdentifier(id, 200) || !isRecord(override)) throw unavailable();

    if (known.has(`${provider}/${id}`) || definedIds.has(id)) entries.push({ ...override, id });
  }

  return entries;
};

const parseThinkingLevelMap = (
  value: unknown,
  fallback: Model<Api>['thinkingLevelMap'],
): Model<Api>['thinkingLevelMap'] => {
  if (value === undefined) return fallback;

  if (!isRecord(value)) throw capabilitiesUnavailable();

  const map: NonNullable<Model<Api>['thinkingLevelMap']> = {};

  for (const [key, level] of Object.entries(value)) {
    const known = THINKING_LEVELS.find((item) => item === key);

    if (!known || (level !== null && !isIdentifier(level, 200))) throw capabilitiesUnavailable();

    map[known] = level;
  }

  return map;
};

const contextWindow = (value: unknown) =>
  typeof value === 'number' && Number.isSafeInteger(value) && value > 0 ? value : undefined;

const addConfiguredModel = (
  provider: string,
  id: string,
  model: Record<string, unknown>,
  knownByReference: Map<string, Model<Api>>,
  result: Map<string, ModelOption>,
) => {
  const reference = `${provider}/${id}`;
  const base = knownByReference.get(reference);
  const thinkingLevelMap = parseThinkingLevelMap(model.thinkingLevelMap, base?.thinkingLevelMap);

  const described = base
    ? {
        ...base,
        reasoning: typeof model.reasoning === 'boolean' ? model.reasoning : base.reasoning,
        thinkingLevelMap,
      }
    : undefined;

  if (described) knownByReference.set(reference, described);

  const previous = result.get(reference);

  result.set(reference, {
    provider,
    id,
    name: isIdentifier(model.name, 200) ? model.name : (previous?.name ?? base?.name ?? id),
    contextWindow:
      contextWindow(model.contextWindow) ?? previous?.contextWindow ?? base?.contextWindow ?? null,
    thinkingLevels: described ? getSupportedThinkingLevels(described) : [],
  });
};

// Only display metadata is read; keys, headers, commands and endpoints are never resolved.
export const configuredModelMetadata = (
  input: unknown,
  known: readonly Model<Api>[] = [],
): ModelOption[] => {
  if (input === undefined || (isRecord(input) && input.providers === undefined)) return [];

  if (!isRecord(input) || !isRecord(input.providers) || Object.keys(input.providers).length > 256)
    throw unavailable();

  const knownByReference = new Map(known.map((model) => [`${model.provider}/${model.id}`, model]));
  const result = new Map<string, ModelOption>();
  let count = 0;

  for (const [provider, config] of Object.entries(input.providers)) {
    if (!isIdentifier(provider, 100) || provider.includes('/') || !isRecord(config))
      throw unavailable();

    for (const model of providerEntries(provider, config, knownByReference)) {
      if (!isRecord(model) || !isIdentifier(model.id, 200)) throw unavailable();

      if (model.type !== undefined && model.type !== 'chat') continue;

      if (++count > 16384) throw new Error('Pi configured model metadata limit exceeded.');

      if (model.reasoning !== undefined && typeof model.reasoning !== 'boolean')
        throw capabilitiesUnavailable();

      addConfiguredModel(provider, model.id, model, knownByReference, result);
    }
  }

  return [...result.values()];
};

export const readSettingsModelCatalog = async (
  options: Parameters<typeof readPiPickerPreferences>[0] = {},
): Promise<SettingsModelCatalog> => {
  const agentDir = options.agentDir ?? getAgentDir();

  const deny = async (): Promise<never> => {
    throw new Error('Model metadata discovery cannot access credentials or storage.');
  };

  // No default auth store, model cache, availability checks, refresh or provider requests.
  const catalog = await ModelRuntime.create({
    modelsPath: null,
    credentials: { read: deny, list: deny, modify: deny, delete: deny },
    modelsStore: { read: deny, write: deny, delete: deny },
    allowModelNetwork: false,
    refreshOnCreate: false,
  });

  for (const provider of await loadPackageProviders(agentDir))
    catalog.registerNativeProvider(provider);

  const known = catalog.getModels();

  const models = new Map(
    known.map((model) => [`${model.provider}/${model.id}`, modelOption(model)]),
  );

  for (const model of configuredModelMetadata(readPiJson(join(agentDir, 'models.json')), known))
    models.set(`${model.provider}/${model.id}`, model);

  return {
    models: [...models.values()].filter(listedProvider),
    preferences: readPiPickerPreferences({ ...options, agentDir }),
  };
};
