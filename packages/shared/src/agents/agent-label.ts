import type { StageAgentProgress } from './stage-agents';

const ROLE_LABELS: Record<StageAgentProgress['role'], string> = {
  investigator: 'Investigator',
  reviewer: 'Reviewer',
  implementer: 'Implementer',
};

export const agentLabel = (agent: Pick<StageAgentProgress, 'agentName' | 'role'>) =>
  agent.agentName ?? ROLE_LABELS[agent.role];
