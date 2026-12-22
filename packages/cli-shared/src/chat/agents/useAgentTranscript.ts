import { useQuery } from '@tanstack/react-query';
import { useApp } from '@visor/cli-shared/app/context';
import { AgentTranscriptSchema } from '@visor/shared/agents/stage-agents';
import type { StageAgentProgress } from '@visor/shared/agents/stage-agents';

import { conversationPath } from '../backend/actions';

const POLL_MS = 1500;

export const useAgentTranscript = (chat: string, agent: StageAgentProgress) => {
  const { chats } = useApp();

  return useQuery({
    queryKey: ['chat', 'agent', chat, agent.id, agent.status],
    queryFn: ({ signal }) =>
      chats.get(
        `${conversationPath(chat)}/agents/${encodeURIComponent(agent.id)}`,
        AgentTranscriptSchema,
        signal,
      ),
    refetchInterval: agent.status === 'running' ? POLL_MS : false,
    placeholderData: (previous) => (previous?.agent.id === agent.id ? previous : undefined),
  });
};
