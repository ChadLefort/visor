import type { RexStatus } from '@visor/shared/rex/rex';
import type {
  TerminalChatAgent,
  TerminalChatAgentState,
  TerminalChatWorkflow,
} from '@visor/shared/terminal/terminal-chat';

import type {
  TranscriptAdapter,
  TranscriptCandidate,
  TranscriptSubagent,
  TranscriptWorkflow,
} from './adapters/types';

const startedAt = (agent: TranscriptSubagent) => agent.createdAt ?? agent.updatedAt;

const runningFirst = (a: TranscriptSubagent, b: TranscriptSubagent) =>
  Number(b.state === 'running') - Number(a.state === 'running') || startedAt(b) - startedAt(a);

export const agentStatus = (state: TerminalChatAgentState): RexStatus =>
  state === 'running' ? 'working' : 'done';

const toChatAgent = ({ id, name, description, state }: TranscriptSubagent): TerminalChatAgent => ({
  id,
  name,
  ...(description ? { description } : {}),
  state,
});

const STATE_NAMES: Record<TerminalChatAgentState, string> = {
  running: 'Running',
  done: 'Done',
  failed: 'Failed',
  stopped: 'Stopped',
};

const progressOf = ({ state, agents }: TranscriptWorkflow) => {
  const ended = agents.filter((agent) => agent.state !== 'running').length;

  const count =
    state === 'running'
      ? `${ended} of ${agents.length} finished`
      : `${agents.length} ${agents.length === 1 ? 'agent' : 'agents'}`;

  return `${STATE_NAMES[state]} · ${count}`;
};

const toChatWorkflow = (run: TranscriptWorkflow): TerminalChatWorkflow => ({
  id: run.id,
  name: run.name,
  state: run.state,
  progress: progressOf(run),
  agents: run.agents.map(toChatAgent),
});

export const shownTranscript = async (
  adapter: TranscriptAdapter,
  session: TranscriptCandidate,
  env: NodeJS.ProcessEnv,
  agentId: string | undefined,
  pid: number | undefined,
) => {
  const listing = (await adapter.subagents?.(session, env, pid)) ?? { agents: [], watchPaths: [] };
  const workflows = listing.workflows ?? [];
  const everyAgent = [...listing.agents, ...workflows.flatMap(({ agents }) => agents)];
  const agent = agentId ? everyAgent.find(({ id }) => id === agentId) : undefined;

  return {
    transcript: agent ?? session,
    agent,
    agents: listing.agents.toSorted(runningFirst).map(toChatAgent),
    workflows: workflows.map(toChatWorkflow),
    subagents: listing.agents,
    watchPaths: listing.watchPaths,
  };
};
