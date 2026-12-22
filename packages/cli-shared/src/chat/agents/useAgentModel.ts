import type { StageAgentProgress } from '@visor/shared/agents/stage-agents';
import { ticketPath } from '@visor/shared/chats/ticket-path';
import { modelReference } from '@visor/shared/models/model-options';

import { useModelCatalog } from '../backend/useModelCatalog';
import { useChat } from '../screen/store';

export const useModelNames = (wanted: boolean) => {
  const chat = useChat((state) => state.key ?? '');
  const { data } = useModelCatalog(`${ticketPath(chat)}/models`, wanted);

  return (used?: string) =>
    data?.models.find(({ provider, id }) => modelReference(provider, id) === used)?.name ??
    used?.replace(/^[^/]+\//, '');
};

export const useAgentModel = (agent?: StageAgentProgress) =>
  useModelNames(agent?.model !== undefined)(agent?.model);
