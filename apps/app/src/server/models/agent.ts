import type { Api, Message, Model } from '@earendil-works/pi-ai';
import { getSupportedThinkingLevels } from '@earendil-works/pi-ai/models';
import type { Models } from '@earendil-works/pi-ai/models';
import { getCurrentSystemMessage } from '@earendil-works/pi-ai/utils/transcript';
import type { calculateContextTokens as piCalculateContextTokens } from '@earendil-works/pi-coding-agent';
import { AgentDoc } from '@earendil-works/pi-durable';
import type { ContextView, ConversationId, EntryRecord, Tx } from '@earendil-works/pi-durable';
import type { AgentStatus } from '@visor/shared/chats/conversation';
import { AgentSettingsSchema } from '@visor/shared/models/model-options';
import type { ModelOption } from '@visor/shared/models/model-options';
import type { ProviderUsageSnapshot } from '@visor/shared/models/provider-usage';
import { parseRequest } from '@visor/shared/responses';

import { FastDoc, supportsFast } from './fast-mode';
import type { ProviderUsageSelection } from './usage/provider-usage';

export const modelOption = (model: Model<Api>): ModelOption => ({
  provider: model.provider,
  id: model.id,
  name: model.name,
  contextWindow: model.contextWindow,
  thinkingLevels: getSupportedThinkingLevels(model),
  ...(supportsFast(model) ? { fast: true } : {}),
});

export const parseAgentSettings = (input: unknown) =>
  parseRequest(
    AgentSettingsSchema,
    input,
    'Provide provider, modelId, and a supported thinkingLevel.',
  );

// What the provider last reported for the whole request, from a finished reply; an aborted or failed
// one reports nothing useful, the way plain Pi skips them.
const reportedTokens = (
  message: Message,
  calculateContextTokens: typeof piCalculateContextTokens,
) =>
  message.role === 'assistant' && message.stopReason !== 'aborted' && message.stopReason !== 'error'
    ? calculateContextTokens(message.usage)
    : 0;

/**
 * The active context's size, the way plain Pi measures it: the provider's own count from the latest
 * reply, plus an estimate of what came after it. A count from before the latest compaction or
 * context edit still includes what they took out, so then, or before the first reply, every message
 * is estimated instead, images included.
 */
export const estimateActiveContext = async (view: ContextView): Promise<number> => {
  const { calculateContextTokens, estimateTokens } =
    await import('@earendil-works/pi-coding-agent');

  const stale = Math.max(
    view.head?.id ?? 0,
    ...view.entries.filter((entry) => entry.edits?.length).map((entry) => entry.id),
  );

  for (let entry = view.entries.length - 1; entry >= 0; entry--) {
    const record = view.entries[entry];
    const messages = view.contributions[entry] ?? [];

    if (!record || record.id <= stale) break;

    for (let index = messages.length - 1; index >= 0; index--) {
      const message = messages[index];
      const reported = message ? reportedTokens(message, calculateContextTokens) : 0;

      if (!reported) continue;

      const after = [...messages.slice(index + 1), ...view.contributions.slice(entry + 1).flat()];

      return reported + after.reduce((sum, item) => sum + estimateTokens(item), 0);
    }
  }

  const system = getCurrentSystemMessage(view.messages);

  return view.messages
    .filter((message) => message.role !== 'system')
    .reduce((sum, message) => sum + estimateTokens(message), system ? estimateTokens(system) : 0);
};

const LEFT_OUT = new Set<string>(['aborted', 'error', 'deferred']);

export type ContextCounter = (tokens: number | undefined, entry: EntryRecord) => number | undefined;

// oxlint-disable-next-line visor/comments -- which replies Pi Durable leaves out of the context
/**
 * Counts `estimateActiveContext` on by one entry, from the provider's latest report. Unknown, so
 * only the whole context can tell, from a compaction or context edit until the next report.
 */
export const loadContextCounter = async (): Promise<ContextCounter> => {
  const { calculateContextTokens, estimateTokens } =
    await import('@earendil-works/pi-coding-agent');

  return (tokens, { head, edits, model = [] }) => {
    if (head !== undefined || edits?.length) return undefined;

    return model
      .filter((message) => message.role !== 'assistant' || !LEFT_OUT.has(message.stopReason))
      .reduce<number | undefined>(
        (total, message) =>
          reportedTokens(message, calculateContextTokens) ||
          (total === undefined ? undefined : total + estimateTokens(message)),
        tokens,
      );
  };
};

export const readAgentStatus = async (
  tx: Tx,
  id: ConversationId,
  models: Models,
  contextTokens: number,
  providerUsage?: (selection?: ProviderUsageSelection) => ProviderUsageSnapshot,
): Promise<AgentStatus> => {
  const state = await tx.doc(AgentDoc, id);
  const ref = state.model ?? { provider: '', modelId: '' };
  const registered = models.getModel(ref.provider, ref.modelId);

  const model = registered
    ? modelOption(registered)
    : {
        provider: ref.provider,
        id: ref.modelId,
        name: ref.modelId || 'Unavailable model',
        contextWindow: null,
        thinkingLevels: [],
      };

  return {
    model,
    ...(providerUsage
      ? { providerUsage: providerUsage({ provider: ref.provider, modelId: ref.modelId }) }
      : {}),
    thinkingLevel: state.thinkingLevel ?? 'off',
    fast: (await tx.doc(FastDoc, id)).on,
    context: {
      tokens: contextTokens,
      window: model.contextWindow,
      estimated: true,
      reason:
        "The provider's count from the latest reply, plus an estimate of what came after it at roughly four characters per token; before the first reply, or after a compaction, every message is estimated.",
    },
    quota: {
      reason:
        'This Pi model-runtime integration does not expose subscription quota. Provider account limits are separate observations, not a verified match to the account used by Pi.',
    },
  };
};
