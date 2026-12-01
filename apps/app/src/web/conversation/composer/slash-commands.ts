export type SlashCommand = {
  name: string;
  description: string;
  typed?: string;
  argument?: string;
  isDisabled?: boolean;
  searchOnly?: boolean;
  run: (argument: string) => void;
};

export const typedCommand = (command: SlashCommand) => command.typed ?? `/${command.name}`;

export const parseCommand = (commands: SlashCommand[], content: string) => {
  const match = /^(\/\S+)(?:\s+([\s\S]*))?$/.exec(content.trim());
  const command = match && commands.find((candidate) => typedCommand(candidate) === match[1]);

  return command ? { command, argument: match[2]?.trim() ?? '' } : undefined;
};
