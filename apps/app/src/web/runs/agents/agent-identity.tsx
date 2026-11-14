/* oxlint-disable react-doctor/only-export-components -- The labels sit beside the glyphs they name. */
import type { StageAgentProgress } from '@visor/shared/stage-agents';
import { Bot, Circle, CircleCheck, CirclePause } from 'lucide-react';
import type { FC } from 'react';

import '../assets/agent-identity.css';

export const AGENT_STATUS_LABELS: Record<StageAgentProgress['status'], string> = {
  running: 'Working',
  reported: 'Result ready',
  blocked: 'Blocked',
};

const ROLE_LABELS: Record<StageAgentProgress['role'], string> = {
  investigator: 'Investigator',
  reviewer: 'Reviewer',
  implementer: 'Implementer',
};

/** A defined agent's own name, or the built-in role a delegation without one ran as. */
export const agentLabel = (agent: Pick<StageAgentProgress, 'agentName' | 'role'>) =>
  agent.agentName ?? ROLE_LABELS[agent.role];

export const AgentGlyph: FC<{ agent: Pick<StageAgentProgress, 'icon'> }> = ({ agent }) => (
  <span className="agent-glyph" aria-hidden="true">
    {agent.icon || <Bot size={16} />}
  </span>
);

const STATUS_ICONS = { running: Circle, reported: CircleCheck, blocked: CirclePause } as const;

export const AgentStatusIcon: FC<{ status: StageAgentProgress['status'] }> = ({ status }) => {
  const Icon = STATUS_ICONS[status];

  return <Icon size={14} />;
};
