/* oxlint-disable react-doctor/only-export-components -- The tones sit beside the glyphs they color. */
import { agentTone } from '@visor/shared/agents/agent-tones';
import type { AgentColor, StageAgentProgress } from '@visor/shared/agents/stage-agents';
import { Bot, Circle, CircleCheck, CirclePause } from 'lucide-react';
import type { CSSProperties, FC } from 'react';

import '../assets/agent-identity.css';

export const agentToneStyle = (color?: AgentColor): CSSProperties & { '--agent-tone': string } => ({
  '--agent-tone': `var(--${agentTone(color)})`,
});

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
