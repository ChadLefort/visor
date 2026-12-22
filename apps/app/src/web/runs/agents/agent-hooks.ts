import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { AGENT_POLL_MS, AgentTranscriptSchema } from '@visor/shared/agents/stage-agents';
import { ticketPath } from '@visor/shared/chats/ticket-path';
import { IMAGE_REFS_HEADERS } from '@visor/shared/images/attachments';
import { call, request } from '@visor/ui/api';

import { conversation } from '~/web/data/conversations';
import { refreshDashboard } from '~/web/data/update-dashboard';

const transcriptKey = (key: string, id: string) => ['agent-transcript', key, id] as const;

const agentPath = (key: string, id: string) =>
  `${ticketPath(key)}/agents/${encodeURIComponent(id)}`;

// Polls while the subagent works; its conversation has no event stream of its own. It stays on
// `request`, whose ETag cache answers an unchanged transcript without parsing it again.
export const useAgentTranscript = (key: string, id: string, active = false) =>
  useQuery({
    queryKey: transcriptKey(key, id),
    queryFn: ({ signal }) =>
      request(agentPath(key, id), AgentTranscriptSchema, { signal, headers: IMAGE_REFS_HEADERS }),
    refetchInterval: (query) =>
      active || query.state.data?.agent.status === 'running' ? AGENT_POLL_MS : false,
  });

type AgentMessage = {
  id: string;
  content: string;
  requestId: string;
  draft?: string;
};

export const useMessageAgent = (
  key: string,
  { onError }: { onError?: (message: AgentMessage) => void } = {},
) => {
  const client = useQueryClient();

  return useMutation({
    retry: false,
    mutationFn: ({ id, draft: _draft, ...input }: AgentMessage) =>
      call(conversation.agents[':id'].messages.$post({ param: { key, id }, json: input })),
    onError: (_error, message) => onError?.(message),
    onSettled: (_answer, _error, { id }) => {
      void client.invalidateQueries({ queryKey: transcriptKey(key, id) });
      void refreshDashboard(client, { conversation: key, streamed: true });
    },
  });
};
