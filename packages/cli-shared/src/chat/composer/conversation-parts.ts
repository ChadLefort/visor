import { providerColors } from '@visor/cli-shared/theme/colors';
import type { CliColors } from '@visor/cli-shared/theme/colors';
import { icons } from '@visor/cli-shared/theme/icons';
import { contextPercent, contextText } from '@visor/shared/chats/context-usage';
import { CONTEXT_LEVELS } from '@visor/shared/chats/conversation';
import type { AgentStatus, ConversationSnapshot } from '@visor/shared/chats/conversation';
import { needsOwner } from '@visor/shared/chats/ticket';
import type { Ticket } from '@visor/shared/chats/ticket';
import { nearUsageLimit, USAGE_LEVELS } from '@visor/shared/models/provider-usage';
import type { ProviderUsageMeter } from '@visor/shared/models/provider-usage';
import { windowLabel } from '@visor/shared/models/usage-labels';

import type { StatusPart, StatusSpan } from './status-parts';

const BRANCH_SHOWN = 26;
const LIMITS_RANK = 4;
const BRANCH_RANK = 10;

const clip = (text: string, length: number) =>
  text.length > length ? `${text.slice(0, length - 1)}…` : text;

export const contextColor = (hex: CliColors, percent: number | null) => {
  if (percent === null) return hex.secondary;

  if (percent > CONTEXT_LEVELS.near) return hex.error;

  return percent > CONTEXT_LEVELS.warn ? hex.warn : hex.success;
};

export const usageColor = (hex: CliColors, percent: number) => {
  if (nearUsageLimit(percent)) return hex.error;

  return percent > USAGE_LEVELS.warn ? hex.warn : hex.success;
};

const statusColor = (hex: CliColors, ticket: Ticket) => {
  if (ticket.failure || ticket.status === 'blocked') return hex.error;

  if (ticket.status === 'running') return hex.info;

  if (ticket.status === 'approval') return hex.warn;

  return needsOwner(ticket) ? hex.blue : hex.muted;
};

export const modelMark = (hex: CliColors, provider: string): StatusSpan => {
  if (provider.startsWith('anthropic') || provider === 'claude-code') {
    return { text: icons.claude, color: providerColors.anthropic };
  }

  return provider.startsWith('openai')
    ? { text: icons.openai, color: providerColors.openai }
    : { text: icons.robot, color: hex.secondary };
};

type ModelPartsOptions = {
  onModel?: () => void;
  onThinking?: () => void;
};

export const modelParts = (
  hex: CliColors,
  agent: Pick<AgentStatus, 'model' | 'thinkingLevel' | 'fast'>,
  { onModel, onThinking }: ModelPartsOptions,
): StatusPart[] => [
  {
    id: 'model',
    rank: 1,
    spans: [
      modelMark(hex, agent.model.provider),
      { text: `  ${agent.model.name}`, color: hex.purple },
      { text: agent.fast ? ` ${icons.bolt}` : '', color: hex.warn },
      { text: ' ▾', color: hex.muted },
    ],
    onPress: onModel,
  },
  ...(agent.model.thinkingLevels.length > 1
    ? [
        {
          id: 'thinking',
          rank: 2,
          spans: [
            { text: `${icons.brain}  `, color: hex.secondary },
            { text: agent.thinkingLevel, color: hex.text },
            { text: ' ▾', color: hex.muted },
          ],
          onPress: onThinking,
        },
      ]
    : []),
];

const contextPart = (
  hex: CliColors,
  context: AgentStatus['context'],
  onPress: () => void,
): StatusPart => {
  const color = contextColor(hex, contextPercent(context));

  return {
    id: 'context',
    rank: 3,
    spans: [
      { text: `${icons.gauge}  `, color },
      { text: contextText(context), color },
    ],
    onPress,
  };
};

const HOUR = 60;
const DAY = 24 * HOUR;

const meterLabel = ({ label, windowMinutes }: ProviderUsageMeter) => {
  if (!windowMinutes) return windowLabel(label);

  return windowMinutes % DAY === 0 ? `${windowMinutes / DAY}d` : `${windowMinutes / HOUR}h`;
};

const limitParts = (
  hex: CliColors,
  meters: readonly ProviderUsageMeter[],
  onPress: () => void,
): StatusPart[] =>
  meters.map((meter, index) => ({
    id: `limit-${meter.label}`,
    rank: LIMITS_RANK + index,
    spans: [
      { text: `${meterLabel(meter)} `, color: hex.muted },
      { text: `${Math.round(meter.percentage)}%`, color: usageColor(hex, meter.percentage) },
    ],
    onPress,
  }));

type ConversationPartsOptions = ModelPartsOptions & {
  spinner: string;
  onBranch: () => void;
  onUsage: () => void;
};

export const conversationParts = (
  hex: CliColors,
  { ticket, agent }: Pick<ConversationSnapshot, 'ticket' | 'agent'>,
  { spinner, onBranch, onUsage, ...model }: ConversationPartsOptions,
): StatusPart[] => [
  {
    id: 'state',
    rank: 0,
    spans: [
      {
        text: ticket.status === 'running' ? spinner : icons.circleFilled,
        color: statusColor(hex, ticket),
      },
    ],
  },
  ...(ticket.branch
    ? [
        {
          id: 'branch',
          rank: BRANCH_RANK,
          spans: [
            { text: `${icons.gitBranch} ${clip(ticket.branch, BRANCH_SHOWN)}`, color: hex.blue },
          ],
          onPress: onBranch,
        },
      ]
    : []),
  ...modelParts(hex, agent, model),
  contextPart(hex, agent.context, onUsage),
  ...limitParts(hex, agent.providerUsage?.meters ?? [], onUsage),
];
