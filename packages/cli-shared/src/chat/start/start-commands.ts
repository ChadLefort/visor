import type { AgentChoice } from '@visor/shared/chats/conversation';
import { startPlaceCommands } from '@visor/shared/composer/conversation-commands';
import { skillCommands, SLASH_COMMANDS } from '@visor/shared/composer/slash-commands';
import type { SlashCommand } from '@visor/shared/composer/slash-commands';
import { thinkingCommand } from '@visor/shared/composer/thinking-command';
import { chatOffer, linkTitle } from '@visor/shared/link-picker/offer';
import type { ThinkingLevel } from '@visor/shared/models/model-options';
import { skillCommand } from '@visor/shared/skills/skill-block';

import type { ChatStore } from '../screen/store';
import type { Skill } from '../suggestions/useSkills';
import type { NewChat } from './useNewChat';

type StartCommandOptions = {
  store: ChatStore;
  chat: Pick<NewChat, 'agent' | 'where' | 'toWorktree' | 'toFolder' | 'start'>;
  box: readonly SlashCommand[];
  skills: readonly Skill[];
  onThinking: (level: ThinkingLevel) => void;
  onShowThinking: (on?: boolean) => void;
  say: (message: string) => void;
};

export const startCommands = ({
  store,
  chat: { agent, where, toWorktree, toFolder, start },
  box,
  skills,
  onThinking,
  onShowThinking,
  say,
}: StartCommandOptions): SlashCommand[] => {
  const { open } = store.getState();
  const inWorktree = where.place.kind === 'worktree';

  const forAgent = (chosen: AgentChoice): SlashCommand[] => [
    { name: 'model', ...SLASH_COMMANDS.model, run: () => open('model') },
    thinkingCommand({
      levels: chosen.model.thinkingLevels,
      current: chosen.thinkingLevel,
      show: onShowThinking,
      setLevel: onThinking,
      say,
    }),
  ];

  return [
    ...(agent ? forAgent(agent) : []),
    { name: 'resume', ...SLASH_COMMANDS.resume, run: () => open('palette') },
    ...box,
    { name: 'where', description: 'Choose where this chat runs', run: () => open('where') },
    { name: 'link', description: linkTitle(chatOffer([])), run: () => open('link') },
    ...startPlaceCommands(inWorktree ? undefined : toWorktree, inWorktree ? toFolder : undefined),
    ...skillCommands(skills, (name, request) => start(skillCommand(name, request))),
  ];
};
