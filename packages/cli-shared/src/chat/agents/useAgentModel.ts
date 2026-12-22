import type { StageAgentProgress } from '@visor/shared/agents/stage-agents';
import { modelReference } from '@visor/shared/models/model-options';

import { conversationPath } from '../backend/actions';
import { useModelCatalog } from '../palette/useModelCatalog';
import { useChat } from '../screen/store';

export const useAgentModel = (agent?: StageAgentProgress) => {
  const used = agent?.model;
  const chat = useChat((state) => state.key ?? '');
  const { data } = useModelCatalog(`${conversationPath(chat)}/models`, used !== undefined);
  const model = data?.models.find(({ provider, id }) => modelReference(provider, id) === used);

  return model?.name ?? used?.replace(/^[^/]+\//, '');
};
