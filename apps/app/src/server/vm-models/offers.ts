import type { Api, Model, ModelCost, ModelInputLimits, Provider } from '@earendil-works/pi-ai';
import type { AgentSettings, ModelChoice } from '@visor/shared/models/model-options';
import { RequestError } from '@visor/shared/responses';
import { GEMINI_IN_VMS, NOT_IN_VM, PACKAGE_NOT_IN_VM, runsInVm } from '@visor/shared/vms/vm-models';
import * as z from 'zod/mini';

import type { ApplicationModelState } from '~/server/models/application-models';
import { claudeCheckFailed } from '~/server/models/claude-code/login';
import { CLAUDE_CODE } from '~/server/models/claude-code/saved-models';
import { providerTraits } from '~/server/models/provider-traits';
import { requireVmModel } from '~/server/vm-visors/require-model';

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

type OfferState = Pick<ApplicationModelState, 'whenLoaded' | 'models' | 'fromPackage'>;

const FROM_PACKAGE = `${PACKAGE_NOT_IN_VM}, because it could run its own tools on your computer. Pick another model.`;

const NOT_SET_UP = 'This model isn’t set up in Visor on your computer. Pick another model.';

// oxlint-disable-next-line visor/comments -- a Pi package's provider can be an agent with its own tools
/** Why a VM can't use a provider here: only ones known to run no tools on this computer answer it. */
export const refusedForVm = (
  { fromPackage }: Pick<OfferState, 'fromPackage'>,
  model: { provider: string },
) => {
  if (!runsInVm(model)) return `${NOT_IN_VM}. ${GEMINI_IN_VMS}`;

  return providerTraits(model.provider).ownTools || fromPackage(model.provider)
    ? FROM_PACKAGE
    : undefined;
};

export const requireModelForVm = async (
  state: Pick<OfferState, 'whenLoaded' | 'fromPackage'>,
  model: ModelChoice | undefined,
) => {
  if (!model) return;

  requireVmModel(model);
  await state.whenLoaded();

  const refused = refusedForVm(state, model);

  if (refused) throw new RequestError('invalid-request', refused);
};

// oxlint-disable-next-line visor/comments -- a VM given no model starts on the first one it was given
export const agentForVm = async (
  state: Pick<ApplicationModelState, 'whenLoaded' | 'initialAgentSettings' | 'fromPackage'>,
  saved?: AgentSettings,
): Promise<AgentSettings | undefined> => {
  await state.whenLoaded();

  if (saved && !refusedForVm(state, saved)) return saved;

  const usual = await state.initialAgentSettings();

  return refusedForVm(state, usual) ? undefined : usual;
};

type Offered = { unknown?: true; subscription: boolean; models: readonly Model<Api>[] };

const offeredBy = async (
  models: OfferState['models'],
  provider: Provider,
): Promise<Offered | undefined> => {
  const plan = provider.auth.oauth?.isSubscription === true;

  try {
    const login = await models.checkAuth(provider.id);

    if (login) {
      return {
        subscription: plan && login.type === 'oauth',
        models: await models.getAvailable(provider.id),
      };
    }

    if (provider.id !== CLAUDE_CODE || !(await claudeCheckFailed())) return undefined;

    return { subscription: plan, models: provider.getModels() };
  } catch {
    return { unknown: true, subscription: false, models: provider.getModels() };
  }
};

// oxlint-disable-next-line visor/comments -- providers can keep a login in a model's address or headers
/**
 * What a VM learns of this computer's models. An address or a header can hold a login, so neither
 * goes. Nothing while Pi's models or logins can't be read, so the VM keeps what it has.
 */
export const modelsToGive = async (state: OfferState): Promise<GivenModels | undefined> => {
  await state.whenLoaded();

  const { models } = state;

  const checked = await Promise.all(
    models
      .getProviders()
      .filter(({ id }) => !refusedForVm(state, { provider: id }))
      .map(async (provider) => ({
        id: provider.id,
        name: provider.name,
        offered: await offeredBy(models, provider),
      })),
  );

  if (checked.every(({ offered }) => offered?.unknown)) return undefined;

  return z.parse(GivenModelsSchema, {
    providers: checked.flatMap(({ offered, ...provider }) =>
      offered?.models.length ? [{ ...provider, ...offered }] : [],
    ),
  });
};

export type Offer = { model: Model<Api> } | { refused: string };

export const offeredModel = async (
  state: OfferState,
  { provider, id }: { provider: string; id: string },
): Promise<Offer> => {
  await state.whenLoaded();

  const refused = refusedForVm(state, { provider });

  if (refused) return { refused };

  const model = state.models.getModel(provider, id);

  return model?.provider === provider ? { model } : { refused: NOT_SET_UP };
};
