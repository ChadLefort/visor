import type { Api, Model, ModelCost, ModelInputLimits } from '@earendil-works/pi-ai';
import { runsInVm } from '@visor/shared/vms/vm-models';
import * as z from 'zod/mini';

import type { ApplicationModelState } from '~/server/models/application-models';

const isObject = (value: unknown) => typeof value === 'object' && value !== null;

const GivenModelSchema = z.object({
  id: z.string(),
  name: z.string(),
  api: z.string(),
  provider: z.string(),
  reasoning: z.boolean(),
  input: z.array(z.enum(['text', 'image'])),
  inputLimits: z.optional(z.custom<ModelInputLimits>(isObject)),
  cost: z.custom<ModelCost>(isObject),
  contextWindow: z.number(),
  maxTokens: z.number(),
  thinkingLevelMap: z.optional(z.record(z.string(), z.nullable(z.string()))),
  promptCache: z.optional(
    z.object({ short: z.optional(z.number()), long: z.optional(z.number()) }),
  ),
  rank: z.optional(z.number()),
  label: z.optional(z.string()),
});

const GivenProviderSchema = z.object({
  id: z.string(),
  name: z.string(),
  subscription: z.boolean(),
  models: z.array(GivenModelSchema),
});

export const GivenModelsSchema = z.object({ providers: z.array(GivenProviderSchema) });

export type GivenModels = z.infer<typeof GivenModelsSchema>;

export type GivenProvider = z.infer<typeof GivenProviderSchema>;

type OfferState = Pick<ApplicationModelState, 'availableModels' | 'models'>;

// oxlint-disable-next-line visor/comments -- providers can keep a login in a model's address or headers
/** What a VM learns of this computer's models. An address or a header can hold a login, so neither goes. */
export const modelsToGive = async (state: OfferState): Promise<GivenModels> => {
  const providers = new Map<string, Model<Api>[]>();

  for (const model of (await state.availableModels()).filter(runsInVm)) {
    providers.set(model.provider, [...(providers.get(model.provider) ?? []), model]);
  }

  return z.parse(GivenModelsSchema, {
    providers: [...providers].map(([id, models]) => ({
      id,
      name: state.models.getProvider(id)?.name ?? id,
      subscription: state.models.isUsingSubscription?.(id) === true,
      models,
    })),
  });
};

export const offeredModel = async (
  state: Pick<OfferState, 'availableModels'>,
  { provider, id }: { provider: string; id: string },
) =>
  runsInVm({ provider })
    ? (await state.availableModels(provider)).find((model) => model.id === id)
    : undefined;
