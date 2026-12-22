import type { CliColors } from '@visor/cli-shared/theme/colors';
import { agentBefore, mentionOptions } from '@visor/shared/composer/mention-options';
import type { MentionItem } from '@visor/shared/composer/mention-options';
import type { MentionQuery } from '@visor/shared/composer/mention-query';
import { mentionDetail, mentionSections } from '@visor/shared/composer/mention-rows';
import type { MentionSources } from '@visor/shared/composer/mentions';
import { matchingCommands, typedCommand } from '@visor/shared/composer/slash-commands';
import type { SlashCommand } from '@visor/shared/composer/slash-commands';

import { mentionLook } from './mention-look';

export type SuggestionSources = {
  commands: readonly SlashCommand[];
  mentions?: MentionSources;
  folder?: string;
};

export type Suggestion = {
  key: string;
  label: string;
  hint?: string;
  detail: string;
  group?: string;
  icon?: string;
  color?: string;
  pick:
    | { text: string }
    | { run: () => void }
    | { insert: string; file?: string; startsAgent: boolean };
};

const commandSuggestion = (command: SlashCommand): Suggestion => ({
  key: command.name,
  label: typedCommand(command),
  hint: command.argument,
  detail: firstLine(command.description),
  pick: command.argument ? { text: `${typedCommand(command)} ` } : { run: () => command.run('') },
});

export const commandSuggestions = (commands: readonly SlashCommand[], text: string) =>
  matchingCommands(
    commands.filter((command) => !command.isDisabled),
    text,
  ).map(commandSuggestion);

const firstLine = (text: string) => text.trim().split('\n')[0] ?? '';

const insertOf = (item: MentionItem) => (item.kind === 'file' ? `@${item.path} ` : item.insert);

type MentionSuggestionsOptions = {
  text: string;
  mention: MentionQuery;
  sources: MentionSources;
  files: readonly string[];
  hex: CliColors;
};

export const mentionSuggestions = ({
  text,
  mention,
  sources,
  files,
  hex,
}: MentionSuggestionsOptions): Suggestion[] => {
  const { from, to, query } = mention;
  const { options, ...step } = mentionOptions(query, sources, agentBefore(text, from, sources));
  const stepping = Boolean(step.levelsOf ?? step.modelsFor);
  const typed = text.slice(from, to);

  const items: MentionItem[] = [
    ...options,
    ...(stepping ? [] : files.map((path) => ({ kind: 'file' as const, path }))),
  ];

  const open = items.filter(
    (item) =>
      (stepping || insertOf(item).trim() !== typed) &&
      !(item.kind === 'council' && item.council.problem),
  );

  return mentionSections(open, step).flatMap(({ label, items: rows }) =>
    rows.map((item) => {
      const { name, icon, color } = mentionLook(hex, item);
      const insert = insertOf(item);

      return {
        key: `${item.kind} ${insert}`,
        label: name,
        detail: item.kind === 'file' ? '' : firstLine(mentionDetail(item) ?? ''),
        group: label,
        icon,
        color,
        pick: {
          insert,
          ...(item.kind === 'file' ? { file: item.path } : {}),
          startsAgent: item.kind === 'definition' || item.kind === 'new-agent',
        },
      };
    }),
  );
};
