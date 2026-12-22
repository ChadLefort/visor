import type { ThinkingLevel } from '../models/model-options';
import { readThinkingCommand, SLASH_COMMANDS } from './slash-commands';
import type { SlashCommand } from './slash-commands';

type ThinkingCommandOptions = {
  levels: readonly ThinkingLevel[];
  current?: ThinkingLevel;
  show: (on?: boolean) => void;
  setLevel: (level: ThinkingLevel) => void;
  say: (message: string) => void;
};

export const thinkingShownNotice = (on: boolean) => `Chats ${on ? 'show' : 'hide'} thinking`;

export const thinkingCommand = ({
  levels,
  current,
  show,
  setLevel,
  say,
}: ThinkingCommandOptions): SlashCommand => ({
  name: 'thinking',
  argument: SLASH_COMMANDS.thinking.argument,
  description: `${SLASH_COMMANDS.thinking.description}${current ? ` (now ${current})` : ''}`,
  run: (argument) => {
    const command = readThinkingCommand(argument, levels);

    if (command.kind === 'toggle') show();
    else if (command.kind === 'show') show(command.on);
    else if (command.kind === 'level') setLevel(command.level);
    else say(command.message);
  },
});
