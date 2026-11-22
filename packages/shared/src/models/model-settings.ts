import type { AgentSettings, ModelOption, ThinkingLevel } from '../types';

/**
 * What a chat runs on with a model: the thinking level asked for while the model offers it, or else
 * its first, and nothing for a model that offers none.
 */
export const settingsForModel = (
  model: ModelOption,
  currentThinking: ThinkingLevel,
): AgentSettings | undefined => {
  const thinkingLevel = model.thinkingLevels.includes(currentThinking)
    ? currentThinking
    : model.thinkingLevels[0];

  return thinkingLevel ? { provider: model.provider, modelId: model.id, thinkingLevel } : undefined;
};
