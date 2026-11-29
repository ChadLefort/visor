export type SlashCommand = {
  name: string;
  description: string;
  argument?: string;
  isDisabled?: boolean;
  searchOnly?: boolean;
  run: (argument: string) => void;
};

export const matchingCommands = (commands: SlashCommand[], content: string) => {
  const typed = /^\/(\S*)$/.exec(content)?.[1];

  if (typed === undefined) return [];

  const query = typed.toLowerCase();

  return commands
    .filter((command) => command.name.includes(query) && (query || !command.searchOnly))
    .sort(
      (first, second) =>
        Number(second.name.startsWith(query)) - Number(first.name.startsWith(query)),
    );
};

export const parseCommand = (commands: SlashCommand[], content: string) => {
  const match = /^\/(\S+)(?:\s+([\s\S]*))?$/.exec(content.trim());
  const command = match && commands.find((candidate) => candidate.name === match[1]);

  return command ? { command, argument: match[2]?.trim() ?? '' } : undefined;
};
