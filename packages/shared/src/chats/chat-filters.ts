import { usefulChoices } from '../filters/filter-choices';
import { repositoryName } from '../projects/project-groups';
import type { Project } from '../projects/projects';
import { projectSection, sectionOf } from '../sections/sections';
import { fallbackStageName } from '../workflow/workflow-config';
import { hasStages, isChat, needsOwner, stageNameOf } from './ticket';
import type { ChatOrigin, Ticket } from './ticket';

export type ConversationFilter = {
  id: string;
  label: string;
  group: string;
  match:
    | 'attention'
    | 'running'
    | 'completed'
    | 'chat'
    | 'ticket'
    | 'source'
    | 'origin'
    | 'linked'
    | 'section'
    | 'stage';
  value?: string;
};

export type FilterGroup = {
  label: string;
  from?: 'section' | 'stage';
  options: ConversationFilter[];
};

export type FilterChoice = ConversationFilter & { count: number; disabled: boolean };

export type FilterSection = { label: string; options: FilterChoice[] };

const group = (
  label: string,
  options: Omit<ConversationFilter, 'group'>[],
  from?: FilterGroup['from'],
): FilterGroup => ({
  label,
  ...(from && { from }),
  options: options.map((option) => ({ ...option, group: label })),
});

const origin = (value: ChatOrigin, label: string) =>
  ({ id: value, label, match: 'origin', value }) as const;

const attention = { id: 'attention', label: 'Needs you', match: 'attention' } as const;
const working = { id: 'working', label: 'Working', match: 'running' } as const;

const PHONE_WORK_FILTERS = [
  group(
    'Project',
    [{ id: 'unsorted', label: 'Unsorted', match: 'section', value: 'unsorted' }],
    'section',
  ),
  group('Type', [
    { id: 'tickets', label: 'Tickets', match: 'ticket' },
    { id: 'chats', label: 'Chats', match: 'chat' },
  ]),
  group('Source', [
    { id: 'jira', label: 'Jira', match: 'source', value: 'jira' },
    { id: 'local', label: 'Local tasks', match: 'source', value: 'local' },
  ]),
  group('Stage', [], 'stage'),
  group('Pull request', [{ id: 'linked', label: 'Has a pull request or ticket', match: 'linked' }]),
];

export const WORK_FILTERS = {
  web: [
    ...PHONE_WORK_FILTERS,
    group('Status', [attention, working, { id: 'done', label: 'Done', match: 'completed' }]),
  ],
  phone: PHONE_WORK_FILTERS,
};

export const CHAT_FILTERS = [
  group('Status', [attention, working]),
  group('Started by', [
    { id: 'yours', label: 'You', match: 'origin' },
    origin('cron', 'Crons'),
    origin('discord', 'Discord'),
    origin('voice', 'Voice'),
    origin('heartbeat', 'Heartbeat'),
    origin('memory', 'Memory reviews'),
    origin('agent', 'From Visor'),
  ]),
  group('Linked', [{ id: 'linked', label: 'Ticket or pull request', match: 'linked' }]),
];

export const keepsConversation = (filter: ConversationFilter, item: Ticket) => {
  switch (filter.match) {
    case 'attention':
      return needsOwner(item);
    case 'running':
      return item.status === 'running';
    case 'completed':
      return item.status === 'completed';
    case 'chat':
      return isChat(item);
    case 'ticket':
      return !isChat(item);
    case 'source':
      return item.source === filter.value;
    case 'linked':
      return Boolean(item.pullRequest ?? item.linkedTicket);
    case 'origin':
      return isChat(item) && item.origin === filter.value;
    case 'section':
      return sectionOf(item) === filter.value;
    case 'stage':
      return hasStages(item) && item.stage === filter.value;
  }
};

type BoardProject = Pick<Project, 'path' | 'name'>;

const PROJECT = projectSection('');

const projectOptions = (
  rows: readonly Ticket[],
  chosen: readonly string[],
  projects: readonly BoardProject[],
) => {
  const names = new Map(projects.map(({ path, name }) => [path, name]));

  const paths = [
    ...projects.map(({ path }) => path),
    ...rows.flatMap((item) => (item.repository ? [item.repository] : [])),
    ...chosen.flatMap((id) => (id.startsWith(PROJECT) ? [id.slice(PROJECT.length)] : [])),
  ];

  return [...new Set(paths)]
    .map((path) => {
      const id = projectSection(path);

      return {
        id,
        label: names.get(path) ?? repositoryName(path),
        match: 'section' as const,
        value: id,
      };
    })
    .sort((a, b) => (a.label.toLowerCase() < b.label.toLowerCase() ? -1 : 1));
};

const STAGE = 'stage:';

const stageOptions = (rows: readonly Ticket[], chosen: readonly string[]) => {
  const staged = rows.filter(hasStages);
  const current = new Set(staged.map((item) => item.stage));

  const ids = [
    ...new Set([
      ...staged
        .flatMap((item) => [...item.stages.map(({ id }) => id), item.stage])
        .filter((id) => current.has(id)),
      ...chosen.flatMap((id) => (id.startsWith(STAGE) ? [id.slice(STAGE.length)] : [])).sort(),
    ]),
  ];

  return ids.map((id) => {
    const holder = staged.find((item) => item.stage === id);

    return {
      id: `${STAGE}${id}`,
      label: holder ? stageNameOf(holder, id) : fallbackStageName(id),
      match: 'stage' as const,
      value: id,
    };
  });
};

export const filterOptions = (
  groups: readonly FilterGroup[],
  rows: readonly Ticket[],
  chosen: readonly string[],
  projects: readonly BoardProject[],
): ConversationFilter[] =>
  groups.flatMap(({ label, from, options }) => {
    if (!from) return options;

    const built =
      from === 'section' ? projectOptions(rows, chosen, projects) : stageOptions(rows, chosen);

    return [...built.map((option) => ({ ...option, group: label })), ...options];
  });

export const applyConversationFilters = (
  options: readonly ConversationFilter[],
  rows: readonly Ticket[],
  chosen: readonly string[],
) => {
  const ids = new Set(chosen);
  const selected = options.filter(({ id }) => ids.has(id));
  const groups = [...new Set(selected.map(({ group }) => group))];

  return rows.filter((item) =>
    groups.every((label) =>
      selected.some((filter) => filter.group === label && keepsConversation(filter, item)),
    ),
  );
};

export const filterMenu = (
  options: readonly ConversationFilter[],
  rows: readonly Ticket[],
  chosen: readonly string[],
): FilterSection[] => {
  const labels = [...new Set(options.map(({ group }) => group))];

  return labels.flatMap((label) => {
    const counted = options
      .filter((option) => option.group === label)
      .map((option) => ({
        ...option,
        count: rows.filter((item) => keepsConversation(option, item)).length,
      }));

    const useful = new Set(usefulChoices(counted, rows.length, chosen));

    const shown = counted
      .filter((choice) => useful.has(choice) || choice.id.startsWith(PROJECT))
      .map((choice) => ({
        ...choice,
        disabled: choice.count === 0 && !chosen.includes(choice.id),
      }));

    return shown.length ? [{ label, options: shown }] : [];
  });
};
