import type { Ticket } from '@visor/shared/chats/ticket';
import { conversationsOf } from '@visor/shared/home/dashboard';
import type { Dashboard } from '@visor/shared/home/dashboard';
import { priorityItems } from '@visor/shared/needs-you/priority';
import { foldedRuns, runsOf, runsUnfolded } from '@visor/shared/workflow/run-rows';

import { isInPlace } from '../start/place';
import type { ChatPlace } from '../start/place';

export type ChatGroup = {
  id: 'needs-you' | 'pinned' | 'here' | 'elsewhere' | 'snoozed';
  label: string;
  items: Ticket[];
  runs: ReadonlyMap<string, readonly Ticket[]>;
};

const latestFirst = (a: Ticket, b: Ticket) => b.updatedAt.localeCompare(a.updatedAt);

export const chatGroups = (
  dashboard: Dashboard | undefined,
  place: ChatPlace | undefined,
  now = Date.now(),
): ChatGroup[] => {
  if (!dashboard) return [];

  const folded = foldedRuns(dashboard);
  const own = ({ key }: Ticket) => !folded.has(key);
  const priority = priorityItems(dashboard, now);
  const waiting = priority.waiting.filter(own);
  const snoozed = priority.snoozed.filter(own);
  const placed = new Set([...waiting, ...snoozed].map(({ key }) => key));

  const listed = conversationsOf<Ticket>(dashboard)
    .filter((item) => own(item) && !placed.has(item.key) && !item.archivedAt)
    .sort(latestFirst);

  const pinned = (dashboard.pins ?? []).flatMap((pin) =>
    pin.kind === 'item' ? listed.filter(({ key }) => key === pin.key) : [],
  );

  const rest = listed.filter((item) => !pinned.includes(item));
  const here = place ? rest.filter((item) => isInPlace(item, place)) : [];

  const groups = [
    { id: 'needs-you', label: 'Needs you', items: waiting },
    { id: 'pinned', label: 'Pinned', items: pinned },
    { id: 'here', label: place?.name ?? 'This project', items: here },
    {
      id: 'elsewhere',
      label: here.length ? 'Other chats' : 'Chats',
      items: rest.filter((item) => !here.includes(item)),
    },
    { id: 'snoozed', label: 'Snoozed', items: snoozed },
  ] satisfies Omit<ChatGroup, 'runs'>[];

  return groups
    .filter(({ items }) => items.length)
    .map((group) => ({
      ...group,
      runs: new Map(group.items.map(({ key }) => [key, runsOf(dashboard, key)])),
    }));
};

export const groupChats = (groups: readonly ChatGroup[]) =>
  groups.flatMap(({ items, runs }) =>
    items.flatMap((item) => [item, ...(runs.get(item.key) ?? [])]),
  );

export const showsRuns = (ticket: Ticket, runs: readonly Ticket[], open = '') => {
  const states = [
    ...runs.map(({ runOf }) => runOf?.state),
    ...(ticket.runs ?? []).map(({ state }) => state),
  ];

  const lively = states.some((state) => state === 'working' || state === 'waiting');

  return runsUnfolded({ waiting: lively || ticket.key === open, runs, open });
};

export const latestChat = (dashboard: Dashboard, place: ChatPlace) =>
  conversationsOf<Ticket>(dashboard)
    .filter((item) => !item.archivedAt && isInPlace(item, place))
    .sort(latestFirst)[0];
