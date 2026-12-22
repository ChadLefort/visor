import { useQuery } from '@tanstack/react-query';
import { useApp } from '@visor/cli-shared/app/context';
import { AGENT_POLL_MS, AgentTranscriptSchema } from '@visor/shared/agents/stage-agents';
import type { StageAgentProgress } from '@visor/shared/agents/stage-agents';
import { ticketPath } from '@visor/shared/chats/ticket-path';

import { agentKey } from '../backend/query-keys';

export const useAgentTranscript = (chat: string, agent: StageAgentProgress) => {
  const { chats } = useApp();

  return useQuery({
    queryKey: agentKey(chat, agent.id, agent.status),
    queryFn: ({ signal }) =>
      chats.get(
        `${ticketPath(chat)}/agents/${encodeURIComponent(agent.id)}`,
        AgentTranscriptSchema,
        signal,
      ),
    refetchInterval: agent.status === 'running' ? AGENT_POLL_MS : false,
    placeholderData: (previous) => (previous?.agent.id === agent.id ? previous : undefined),
  });
};
