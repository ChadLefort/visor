import type { Ticket } from '@visor/shared/chats/ticket';
import type { Need } from '@visor/shared/needs-you/listed-needs';
import { NEEDS_YOU_SHOWN } from '@visor/shared/needs-you/needs-you';

import { chatOf, showsRuns } from './chat-groups';
import type { ChatGroup } from './chat-groups';

export type GroupRow = { need: Need; ticket?: Ticket; runs: readonly Ticket[]; unfolded: boolean };

export type ListedGroup = Pick<ChatGroup, 'id' | 'label'> & {
  count: number;
  folded: boolean;
  first?: string;
  rows: readonly GroupRow[];
  more?: string;
};

type ListedOptions = {
  folded: readonly string[];
  allNeeds: boolean;
  unfolds: boolean;
  current?: string;
};

export const listedGroups = (
  groups: readonly ChatGroup[],
  { folded, allNeeds, unfolds, current }: ListedOptions,
): ListedGroup[] =>
  groups.map(({ id, label, rows, runs }) => {
    const isFolded = folded.includes(id);
    const extra = id === 'needs-you' ? rows.length - NEEDS_YOU_SHOWN : 0;

    const holdsOpen = (row: Need) =>
      row.id === current || runs.get(row.id)?.some(({ key }) => key === current);

    const listed = extra > 0 && !allNeeds ? rows.slice(0, NEEDS_YOU_SHOWN) : rows;

    return {
      id,
      label,
      count: rows.length,
      folded: isFolded,
      first: rows[0]?.id,
      rows: (isFolded ? rows.filter(holdsOpen) : listed).map((need) => {
        const ticket = chatOf(need);
        const under = runs.get(need.id) ?? [];

        return {
          need,
          ticket,
          runs: under,
          unfolded: unfolds && ticket !== undefined && showsRuns(ticket, under, current),
        };
      }),
      ...(extra > 0 && !isFolded ? { more: allNeeds ? 'Show fewer' : `Show ${extra} more` } : {}),
    };
  });

export type ListStop = { key: string } & (
  | { kind: 'new' | 'more' }
  | { kind: 'heading'; group: ListedGroup }
  | { kind: 'need'; group: ListedGroup; need: Need }
  | { kind: 'chat'; group: ListedGroup }
);

export const headingKey = (id: string) => `group ${id}`;

export const NEW_CHAT: ListStop = { kind: 'new', key: 'new' };

export const MORE_NEEDS: ListStop = { kind: 'more', key: 'more' };

export const stopOf = (group: ListedGroup, need: Need): ListStop =>
  group.id === 'needs-you'
    ? { kind: 'need', key: need.id, group, need }
    : { kind: 'chat', key: need.id, group };

export const listStops = (groups: readonly ListedGroup[]): ListStop[] =>
  groups.flatMap((group): ListStop[] => [
    ...(group.folded ? [{ kind: 'heading' as const, key: headingKey(group.id), group }] : []),
    ...group.rows.flatMap(({ need, runs, unfolded }): ListStop[] => [
      stopOf(group, need),
      ...(unfolded ? runs.map(({ key }) => ({ kind: 'chat' as const, key, group })) : []),
    ]),
    ...(group.more ? [MORE_NEEDS] : []),
  ]);
