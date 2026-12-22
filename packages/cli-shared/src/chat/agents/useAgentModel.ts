import type { StageAgentProgress } from '@visor/shared/agents/stage-agents';
import { modelReference } from '@visor/shared/models/model-options';

import { conversationPath } from '../backend/actions';
import { useModelCatalog } from '../palette/useModelCatalog';
import { useChat } from '../screen/store';

export const useModelNames = (wanted: boolean) => {
  const chat = useChat((state) => state.key ?? '');
  const { data } = useModelCatalog(`${conversationPath(chat)}/models`, wanted);

  return (used?: string) =>
    data?.models.find(({ provider, id }) => modelReference(provider, id) === used)?.name ??
    used?.replace(/^[^/]+\//, '');
};

export const useAgentModel = (agent?: StageAgentProgress) =>
  useModelNames(agent?.model !== undefined)(agent?.model);
