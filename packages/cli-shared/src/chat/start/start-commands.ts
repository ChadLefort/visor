import type { AgentChoice } from '@visor/shared/chats/conversation';
import { readThinkingCommand, SLASH_COMMANDS } from '@visor/shared/composer/slash-commands';
import type { SlashCommand } from '@visor/shared/composer/slash-commands';
import type { ThinkingLevel } from '@visor/shared/models/model-options';

import type { ChatStore } from '../screen/store';
import type { NewChat } from './useNewChat';

type StartCommandOptions = {
  store: ChatStore;
  chat: Pick<NewChat, 'agent' | 'worktree' | 'toggleWorktree'>;
  onThinking: (level: ThinkingLevel) => void;
  say: (message: string) => void;
  quit: () => void;
};

export const startCommands = ({
  store,
  chat: { agent, worktree, toggleWorktree },
  onThinking,
  say,
  quit,
}: StartCommandOptions): SlashCommand[] => {
  const { open, setLeader } = store.getState();

  const forAgent = (chosen: AgentChoice): SlashCommand[] => [
    { name: 'model', ...SLASH_COMMANDS.model, run: () => open('model') },
    {
      name: 'thinking',
      argument: '[level]',
      description: `Set the thinking level (now ${chosen.thinkingLevel})`,
      run: (typed) => {
        const command = readThinkingCommand(typed, chosen.model.thinkingLevels);

        if (command.kind === 'unknown') return say(command.message);

        if (command.kind === 'level') return onThinking(command.level);

        open('thinking');
      },
    },
  ];

  return [
    ...(agent ? forAgent(agent) : []),
    { name: 'resume', ...SLASH_COMMANDS.resume, run: () => open('palette') },
    { name: 'theme', description: 'Change the theme', run: () => open('theme') },
    { name: 'keys', description: 'Show the keys', run: () => setLeader(true) },
    { name: 'quit', description: 'Leave Visor', run: quit },
    ...(toggleWorktree
      ? [
          {
            name: worktree ? 'folder' : 'worktree',
            description: worktree ? 'Work in this folder' : 'Work in a new worktree',
            run: toggleWorktree,
          },
        ]
      : []),
  ];
};
