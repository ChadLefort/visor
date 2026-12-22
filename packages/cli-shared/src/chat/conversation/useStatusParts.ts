import { spinnerAt, useFrame } from '@visor/cli-shared/components/frames';
import { useHex } from '@visor/cli-shared/theme/colors';
import { icons } from '@visor/cli-shared/theme/icons';
import type { StageAgentProgress } from '@visor/shared/agents/stage-agents';
import type { ConversationSnapshot } from '@visor/shared/chats/conversation';

import { useAgentModel } from '../agents/useAgentModel';
import { conversationParts } from '../composer/conversation-parts';
import type { StatusPart } from '../composer/status-parts';
import { useChat } from '../screen/store';

type StatusPartsOptions = { snapshot: ConversationSnapshot; agent?: StageAgentProgress };

export const useStatusParts = ({ snapshot, agent }: StatusPartsOptions): StatusPart[] => {
  const hex = useHex();
  const spinner = spinnerAt(useFrame());
  const open = useChat((state) => state.open);
  const showTab = useChat((state) => state.showTab);
  const model = useAgentModel(agent);

  if (agent) {
    const working = agent.status === 'running';

    return [
      {
        id: 'state',
        rank: 0,
        spans: [
          {
            text: working ? spinner : icons.circleFilled,
            color: working ? hex.info : hex.muted,
          },
        ],
      },
      ...(model
        ? [
            {
              id: 'model',
              rank: 1,
              spans: [{ text: model, color: hex.purple }],
            },
          ]
        : []),
      ...(agent.thinking
        ? [
            {
              id: 'thinking',
              rank: 2,
              spans: [
                { text: `${icons.brain}  `, color: hex.secondary },
                { text: agent.thinking, color: hex.text },
              ],
            },
          ]
        : []),
    ];
  }

  return conversationParts(hex, snapshot, {
    spinner,
    onBranch: () => showTab('changes'),
    onContext: () => showTab('details'),
    onModel: () => open('model'),
    onThinking: () => open('thinking'),
  });
};
