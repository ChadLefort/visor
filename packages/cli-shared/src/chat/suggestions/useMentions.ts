import { useQuery } from '@tanstack/react-query';
import { useApp } from '@visor/cli-shared/app/context';
import { useHex } from '@visor/cli-shared/theme/colors';
import { icons } from '@visor/cli-shared/theme/icons';
import { agentTone } from '@visor/shared/agents/agent-tones';
import type { StageAgentProgress } from '@visor/shared/agents/stage-agents';
import {
  agentToken,
  definitionToken,
  MentionAgentDefinitionsSchema,
} from '@visor/shared/composer/mentions';

import { agentName, toneColor } from '../agents/agent-look';
import type { MentionChoice } from './suggestions';

const firstLine = (text: string) => text.trim().split('\n')[0] ?? '';

export const useMentions = (
  definitions: string,
  agents: readonly StageAgentProgress[],
): MentionChoice[] => {
  const hex = useHex();
  const { chats } = useApp();

  const { data = [] } = useQuery({
    queryKey: ['chat', 'definitions', definitions],
    queryFn: ({ signal }) => chats.get(definitions, MentionAgentDefinitionsSchema, signal),
    staleTime: 60_000,
  });

  return [
    ...agents.map((agent) => ({
      token: agentToken(agent),
      label: agentName(agent),
      detail: `${agentName(agent)} · ${firstLine(agent.assignment)}`,
      icon: agent.icon ?? icons.robot,
      color: toneColor(hex, agentTone(agent.color)),
    })),
    {
      token: '@subagent',
      label: 'subagent',
      detail: 'Start a new subagent on a task',
      icon: icons.robot,
      color: hex.info,
    },
    ...data.map((definition) => ({
      token: definitionToken(definition),
      label: definition.name,
      detail: firstLine(definition.description),
      icon: definition.icon ?? icons.robot,
      color: toneColor(hex, agentTone(definition.color)),
    })),
  ];
};
