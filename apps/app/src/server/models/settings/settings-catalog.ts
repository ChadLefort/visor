import { join } from 'node:path';

import type { Api, Model } from '@earendil-works/pi-ai';
import { getSupportedThinkingLevels } from '@earendil-works/pi-ai/models';
import { modelReference, THINKING_LEVELS } from '@visor/shared/models/model-options';
import type { ModelOption } from '@visor/shared/models/model-options';
import { identifier, isIdentifier } from '@visor/shared/models/model-preferences';
import { JsonObjectSchema, parseOrThrow } from '@visor/shared/wire';
import * as z from 'zod/mini';

import { piAgentDir } from '~/server/runtime/home';

import { modelOption } from '../agent';
import { readPiJson } from './global-settings-file';
import { loadProviders } from './package-providers';

export type SettingsModelCatalog = { models: ModelOption[] };

const unavailable = () => new Error('Pi configured model metadata is unavailable.');

const capabilitiesUnavailable = () =>
  new Error('Pi configured model capabilities are unavailable.');

const atMost = (max: number) =>
  z.refine<Record<string, unknown>>((value) => Object.keys(value).length <= max);

const CatalogSchema = z.object({
  providers: z.optional(z.record(z.string(), z.unknown()).check(atMost(256))),
});

const ProviderSchema = z.object({
  models: z.optional(z.array(z.unknown()).check(z.maxLength(4096))),
  modelOverrides: z.optional(z.record(identifier(200), JsonObjectSchema).check(atMost(4096))),
});

const ConfiguredModelSchema = z.object({
  id: identifier(200),
  type: z.optional(z.unknown()),
});

const CapabilitiesSchema = z.object({
  reasoning: z.optional(z.boolean()),
  thinkingLevelMap: z.optional(
    z.partialRecord(z.enum(THINKING_LEVELS), z.nullable(identifier(200))),
  ),
  name: z.catch(z.optional(identifier(200)), undefined),
  contextWindow: z.catch(z.optional(z.int().check(z.positive())), undefined),
});

const DefinedIdSchema = z.object({ id: z.string() });

type Capabilities = z.infer<typeof CapabilitiesSchema>;

// Definitions plus overrides of models that already exist, all as raw entries to validate.
const providerEntries = (provider: string, config: unknown, known: Map<string, Model<Api>>) => {
  const { models: definitions = [], modelOverrides = {} } = parseOrThrow(
    ProviderSchema,
    config,
    unavailable,
  );

  const entries = [...definitions];

  const definedIds = new Set(
    definitions.flatMap((model) => {
      const defined = z.safeParse(DefinedIdSchema, model);

      return defined.success ? [defined.data.id] : [];
    }),
  );

  for (const [id, override] of Object.entries(modelOverrides)) {
    if (known.has(modelReference(provider, id)) || definedIds.has(id)) {
      entries.push({ ...override, id });
    }
  }

  return entries;
};

const addConfiguredModel = (
  provider: string,
  id: string,
  model: Capabilities,
  knownByReference: Map<string, Model<Api>>,
  result: Map<string, ModelOption>,
) => {
  const reference = modelReference(provider, id);
  const base = knownByReference.get(reference);

  const described = base
    ? {
        ...base,
        reasoning: model.reasoning ?? base.reasoning,
        thinkingLevelMap: model.thinkingLevelMap ?? base.thinkingLevelMap,
      }
    : undefined;

  if (described) knownByReference.set(reference, described);

  const previous = result.get(reference);

  result.set(reference, {
    provider,
    id,
    name: model.name ?? previous?.name ?? base?.name ?? id,
    contextWindow: model.contextWindow ?? previous?.contextWindow ?? base?.contextWindow ?? null,
    thinkingLevels: described ? getSupportedThinkingLevels(described) : [],
  });
};

// Only display metadata is read; keys, headers, commands and endpoints are never resolved.
const configuredModelMetadata = (
  input: unknown,
  known: readonly Model<Api>[] = [],
): ModelOption[] => {
  if (input === undefined) return [];

  const { providers } = parseOrThrow(CatalogSchema, input, unavailable);

  if (!providers) return [];

  const knownByReference = new Map(
    known.map((model) => [modelReference(model.provider, model.id), model]),
  );

  const result = new Map<string, ModelOption>();
  let count = 0;

  for (const [provider, config] of Object.entries(providers)) {
    if (!isIdentifier(provider, 100) || provider.includes('/')) throw unavailable();

    for (const entry of providerEntries(provider, config, knownByReference)) {
      const model = parseOrThrow(ConfiguredModelSchema, entry, unavailable);

      if (model.type !== undefined && model.type !== 'chat') continue;

      if (++count > 16_384) throw new Error('Pi configured model metadata limit exceeded.');

      const capabilities = parseOrThrow(CapabilitiesSchema, entry, capabilitiesUnavailable);

      addConfiguredModel(provider, model.id, capabilities, knownByReference, result);
    }
  }

  return [...result.values()];
};

export const readSettingsModelCatalog = async (
  options: { agentDir?: string } = {},
): Promise<SettingsModelCatalog> => {
  const agentDir = options.agentDir ?? piAgentDir();

  const deny = async (): Promise<never> => {
    throw new Error('Model metadata discovery cannot access credentials or storage.');
  };

  const { ModelRuntime } = await import('@earendil-works/pi-coding-agent');

  // No default auth store, model cache, availability checks, refresh or provider requests.
  const catalog = await ModelRuntime.create({
    modelsPath: null,
    credentials: { read: deny, list: deny, modify: deny, delete: deny },
    modelsStore: { read: deny, write: deny, delete: deny },
    allowModelNetwork: false,
    refreshOnCreate: false,
  });

  for (const provider of await loadProviders(agentDir)) catalog.registerNativeProvider(provider);

  const known = catalog.getModels();

  const models = new Map(
    known.map((model) => [modelReference(model.provider, model.id), modelOption(model)]),
  );

  for (const model of configuredModelMetadata(readPiJson(join(agentDir, 'models.json')), known)) {
    models.set(modelReference(model.provider, model.id), model);
  }

  return { models: [...models.values()] };
};
