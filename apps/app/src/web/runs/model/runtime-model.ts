import type { AgentSettings, ModelOption, ThinkingLevel } from '@visor/shared/types';

export const modelKey = (model: ModelOption) => JSON.stringify([model.provider, model.id]);

export const settingsForModel = (
  model: ModelOption,
  currentThinking: ThinkingLevel,
): AgentSettings | undefined => {
  const thinkingLevel = model.thinkingLevels.includes(currentThinking)
    ? currentThinking
    : model.thinkingLevels[0];

  return thinkingLevel ? { provider: model.provider, modelId: model.id, thinkingLevel } : undefined;
};
