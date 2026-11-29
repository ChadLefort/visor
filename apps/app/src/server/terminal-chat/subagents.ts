import type { RexStatus } from '@visor/shared/rex';
import type { TerminalChatAgent, TerminalChatAgentState } from '@visor/shared/terminal-chat';

import type { TranscriptAdapter, TranscriptCandidate, TranscriptSubagent } from './adapters/types';

const startedAt = (agent: TranscriptSubagent) => agent.createdAt ?? agent.updatedAt;

/** What a subagent is doing, as a chat's status says it. */
export const agentStatus = (state: TerminalChatAgentState): RexStatus =>
  state === 'running' ? 'working' : 'done';

const toChatAgent = ({ id, name, description, state }: TranscriptSubagent): TerminalChatAgent => ({
  id,
  name,
  ...(description ? { description } : {}),
  state,
});

/**
 * What the chat shows of a session: the subagent it asks for, while the session has it, else the
 * session's own transcript, with the session's subagents, newest first.
 */
export const shownTranscript = async (
  adapter: TranscriptAdapter,
  session: TranscriptCandidate,
  home: string,
  agentId: string | undefined,
) => {
  const listing = (await adapter.subagents?.(session, home)) ?? { agents: [], watchPaths: [] };
  const agent = agentId ? listing.agents.find(({ id }) => id === agentId) : undefined;

  return {
    transcript: agent ?? session,
    agent,
    agents: listing.agents.toSorted((a, b) => startedAt(b) - startedAt(a)).map(toChatAgent),
    watchPaths: listing.watchPaths,
  };
};
