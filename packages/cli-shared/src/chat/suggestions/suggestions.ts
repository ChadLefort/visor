import { matchingCommands, typedCommand } from '@visor/shared/composer/slash-commands';
import type { SlashCommand } from '@visor/shared/composer/slash-commands';

export type MentionChoice = {
  token: string;
  label: string;
  detail: string;
  icon: string;
  color: string;
};

export type Suggestion = {
  key: string;
  label: string;
  hint?: string;
  detail: string;
  icon?: string;
  color?: string;
  pick: { text: string } | { run: () => void };
};

const MENTION = /(?:^|[\s([{])(@[\w:.-]*)$/u;

const commandSuggestion = (command: SlashCommand): Suggestion => ({
  key: command.name,
  label: typedCommand(command),
  hint: command.argument,
  detail: command.description,
  pick: command.argument ? { text: `${typedCommand(command)} ` } : { run: () => command.run('') },
});

export type SuggestionSources = {
  commands: readonly SlashCommand[];
  mentions: readonly MentionChoice[];
};

export const suggestionsFor = (
  text: string,
  cursor: number,
  { commands, mentions }: SuggestionSources,
): Suggestion[] => {
  const offered = matchingCommands(
    commands.filter((command) => !command.isDisabled),
    text,
  );

  if (offered.length) return offered.map(commandSuggestion);

  const before = text.slice(0, cursor);
  const typed = MENTION.exec(before)?.[1];

  if (typed === undefined) return [];

  const query = typed.slice(1).toLowerCase();
  const start = before.slice(0, before.length - typed.length);
  const rest = text.slice(cursor);

  return mentions
    .filter(({ token, label }) => `${token} ${label}`.toLowerCase().includes(query))
    .filter(({ token }) => token !== typed)
    .map((mention) => ({
      key: mention.token,
      label: mention.token,
      detail: mention.detail,
      icon: mention.icon,
      color: mention.color,
      pick: { text: `${start}${mention.token} ${rest.trimStart()}` },
    }));
};
