import type { TextContent } from '@earendil-works/pi-ai';
import { WorkflowControlError } from '@visor/shared/responses';
import { parseModelReference } from '@visor/shared/types';

import type { ReadSettings } from '@/server/settings/repository';

import type { ApplicationModelState } from './application-models';

type CompleteTextInput = {
  systemPrompt: string;
  prompt: string;
  model?: { provider: string; modelId: string };
  signal?: AbortSignal;
};

const pickModel = async (
  modelState: ApplicationModelState,
  readSettings: ReadSettings,
  requested?: { provider: string; modelId: string },
) => {
  if (requested) return requested;

  const saved = (await readSettings()).gitCommitModel;
  const configured = saved ? parseModelReference(saved) : undefined;

  if (configured) return { provider: configured.provider, modelId: configured.modelId };

  return modelState.defaultModel();
};

const abortError = () => {
  const error = new Error('The request was cancelled.');

  error.name = 'AbortError';

  return error;
};

/**
 * Runs a single non-reasoning completion for short server-side tasks such as commit messages,
 * using the requested model, the saved `gitCommitModel` setting, or Visor's default model.
 */
export const createCommitMessageCompleter =
  (modelState: ApplicationModelState, readSettings: ReadSettings) =>
  async ({ systemPrompt, prompt, model, signal }: CompleteTextInput): Promise<string> => {
    signal?.throwIfAborted();
    await modelState.initialize();

    const chosen = await pickModel(modelState, readSettings, model);

    if (!chosen)
      throw new WorkflowControlError(
        'unavailable',
        'Configure an available model before generating a commit message.',
      );

    const registered = modelState.models.getModel(chosen.provider, chosen.modelId);

    if (!registered)
      throw new WorkflowControlError(
        'unavailable',
        'The selected model is not registered. Pick another model.',
      );

    const available = await modelState.availableModels(chosen.provider);

    if (!available.some((item) => item.id === chosen.modelId))
      throw new WorkflowControlError(
        'unavailable',
        'The selected model is unavailable. Pick another model or check its credentials.',
      );

    const reply = await modelState.runtimeModels.completeSimple(
      registered,
      {
        systemPrompt,
        messages: [{ role: 'user', content: prompt, timestamp: Date.now() }],
      },
      { signal },
    );

    if (reply.stopReason === 'aborted') throw abortError();

    if (reply.stopReason === 'error')
      throw new WorkflowControlError(
        'unavailable',
        reply.errorMessage || 'The model could not generate a commit message.',
      );

    return reply.content
      .filter((block): block is TextContent => block.type === 'text')
      .map((block) => block.text)
      .join('');
  };
