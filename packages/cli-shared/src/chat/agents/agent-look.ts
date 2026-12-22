import type { CliColor, CliColors } from '@visor/cli-shared/theme/colors';
import type { AGENT_TONE_FALLBACK, AGENT_TONES } from '@visor/shared/agents/agent-tones';
import type { StageAgentProgress } from '@visor/shared/agents/stage-agents';

type AgentTone = (typeof AGENT_TONES)[keyof typeof AGENT_TONES] | typeof AGENT_TONE_FALLBACK;

const TONE_COLORS: Record<AgentTone, CliColor> = {
  red: 'error',
  orange: 'orange',
  yellow: 'warn',
  green: 'success',
  cyan: 'info',
  teal: 'info',
  blue: 'blue',
  purple: 'purple',
  muted: 'secondary',
};

export const toneRole = (tone: AgentTone) => TONE_COLORS[tone];

export const toneColor = (hex: CliColors, tone: AgentTone) => hex[toneRole(tone)];

export const agentName = (agent: StageAgentProgress) => agent.agentName ?? 'Subagent';

export const agentsWorking = (agents: readonly StageAgentProgress[]) =>
  agents.filter(({ status }) => status === 'running').length;
