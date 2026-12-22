import type { CliColors } from '@visor/cli-shared/theme/colors';
import { icons } from '@visor/cli-shared/theme/icons';
import { agentTone } from '@visor/shared/agents/agent-tones';
import type { MentionItem } from '@visor/shared/composer/mention-options';

import { agentName, toneColor } from '../agents/agent-look';
import { modelMark } from '../status-line/conversation-parts';

type MentionLook = { name: string; icon: string; color: string };

export const mentionLook = (hex: CliColors, item: MentionItem): MentionLook => {
  switch (item.kind) {
    case 'instance':
      return { name: item.instance.name, icon: icons.home, color: hex.success };
    case 'conversation':
      return { name: item.conversation.summary, icon: icons.chat, color: hex.success };
    case 'model': {
      const { text, color } = modelMark(hex, item.model.provider);
      const level = item.thinkingLevel ? ` ${item.thinkingLevel}` : '';

      return { name: `${item.model.name}${level}`, icon: text, color: color ?? hex.purple };
    }
    case 'own-model':
      return { name: 'Its own model', icon: icons.robot, color: hex.secondary };
    case 'agent':
      return {
        name: agentName(item.agent),
        icon: item.agent.icon ?? icons.robot,
        color: toneColor(hex, agentTone(item.agent.color)),
      };
    case 'definition':
      return {
        name: item.definition.name,
        icon: item.definition.icon ?? icons.robot,
        color: toneColor(hex, agentTone(item.definition.color)),
      };
    case 'new-agent':
      return { name: 'New subagent', icon: icons.robot, color: hex.info };
    case 'workflow':
      return { name: item.workflow.name, icon: icons.flag, color: hex.warn };
    case 'council':
      return { name: item.council.name, icon: icons.profile, color: hex.orange };
    case 'file':
      return { name: item.path, icon: icons.log, color: hex.info };
  }
};
