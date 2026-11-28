import type { TextContent } from '@earendil-works/pi-ai';
import { parseModelReferenceParts } from '@visor/shared/models/model-preferences';
import { WorkflowControlError } from '@visor/shared/responses';

import type { CommitMessageComplete } from '~/server/git/commit-message';
import type { ReadSettings } from '~/server/settings/repository';

import type { ApplicationModelState } from './application-models';

const pickModel = async (
  modelState: ApplicationModelState,
  readSettings: ReadSettings,
  requested?: { provider: string; modelId: string },
) => {
  if (requested) return requested;

  const configured = parseModelReferenceParts((await readSettings()).gitCommitModel);

  if (configured) return configured;

  return modelState.defaultModel();
};

/**
 * Runs a single non-reasoning completion for short server-side tasks such as commit messages,
 * using the requested model, the saved `gitCommitModel` setting, or Visor's default model.
 */
export const createCommitMessageCompleter =
  (modelState: ApplicationModelState, readSettings: ReadSettings): CommitMessageComplete =>
  async ({ systemPrompt, prompt, model, signal }) => {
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

    if (reply.stopReason === 'aborted')
      throw new DOMException('The request was cancelled.', 'AbortError');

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
