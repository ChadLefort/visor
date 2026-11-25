import type { Context } from '@earendil-works/chord/context';
import { configure, type Conversation } from '@earendil-works/pi-durable';
import type { AgentChoice } from '@visor/shared/conversation';
import { chooseThinkingLevel } from '@visor/shared/models/model-thinking';
import { RequestError, WorkflowControlError } from '@visor/shared/responses';
import { type AgentSettings, type ModelChoice, modelReference } from '@visor/shared/types';

import { offerTurn } from '@/server/antigravity/access';
import { modelOption } from '@/server/models/agent';
import { FastDoc } from '@/server/models/fast-mode';
import { requireItem } from '@/server/workflow/documents';

import type { ApplicationModelState } from './application-models';

type TicketAgentSettingsOptions = {
  state: ApplicationModelState;
  context: Context;
  findConversation: (key: string) => Promise<Conversation>;
  serialize: <T>(key: string, work: () => Promise<T>) => Promise<T>;
};

// Checks that a requested model is registered here and supports the thinking level.
export const requireAgentSettings = async (
  state: ApplicationModelState,
  { provider, modelId, thinkingLevel, fast }: AgentSettings,
) => {
  const settings = { provider, modelId, thinkingLevel, ...(fast === undefined ? {} : { fast }) };

  await state.initialize();

  if (!state.models.getProvider(provider))
    throw new RequestError(
      'invalid-request',
      'This provider is not available in this server mode.',
    );

  const available = await state.availableModels(provider);
  const selected = available.find((model) => model.id === settings.modelId);

  if (!selected) throw new RequestError('invalid-request', 'Select an available registered model.');

  if (!modelOption(selected).thinkingLevels.includes(settings.thinkingLevel))
    throw new RequestError(
      'invalid-request',
      'This model does not support the selected thinking level.',
    );

  return settings;
};

/**
 * A chosen model's settings, with the default thinking level, or one it has, when none was chosen.
 * Another instance asks with a model of its own, so a model this one can't use says so plainly.
 */
export const chosenAgentSettings = async (
  state: ApplicationModelState,
  { provider, modelId, thinkingLevel }: ModelChoice,
) => {
  await state.initialize();

  const model = state.models.getProvider(provider)
    ? (await state.availableModels(provider)).find((item) => item.id === modelId)
    : undefined;

  const levels = model ? modelOption(model).thinkingLevels : [];

  if (!model || (thinkingLevel && !levels.includes(thinkingLevel)))
    throw new WorkflowControlError(
      'invalid-request',
      model
        ? `${model.name} can't think at ${thinkingLevel} on this instance.`
        : `${modelReference(provider, modelId)} isn't signed in on this instance.`,
    );

  const level =
    thinkingLevel ??
    chooseThinkingLevel(levels, (await state.initialAgentSettings()).thinkingLevel);

  return requireAgentSettings(state, { provider, modelId, thinkingLevel: level ?? 'off' });
};

/**
 * Sets the model a conversation runs on and how, for its next request, and answers with just that
 * choice; the rest of the conversation is unchanged, so it isn't read again.
 */
export const updateTicketAgentSettings = async (
  { state, context, findConversation, serialize }: TicketAgentSettingsOptions,
  key: string,
  input: AgentSettings,
): Promise<AgentChoice> =>
  serialize(key, async () => {
    const settings = await requireAgentSettings(state, input);
    const conversation = await findConversation(key);
    const registered = state.models.getModel(settings.provider, settings.modelId);

    if (!registered)
      throw new RequestError('invalid-request', 'Select an available registered model.');

    const fast = await conversation.commit(async (tx) => {
      const current = await requireItem(tx, conversation.id);

      await configure(tx, conversation.id, {
        model: { provider: settings.provider, modelId: settings.modelId },
        thinkingLevel: settings.thinkingLevel,
      });

      await offerTurn(tx, conversation.id, settings.provider);

      const mode = await tx.doc(FastDoc, conversation.id);

      if (settings.fast !== undefined) mode.on = settings.fast;

      current.updatedAt = new Date().toISOString();

      return mode.on;
    }, context);

    return { model: modelOption(registered), thinkingLevel: settings.thinkingLevel, fast };
  });
