import type { Ticket } from '@visor/shared/chats/ticket';
import { conversationsOf } from '@visor/shared/home/dashboard';
import type { Dashboard } from '@visor/shared/home/dashboard';
import { priorityItems } from '@visor/shared/needs-you/priority';

import { isInPlace } from '../start/place';
import type { ChatPlace } from '../start/place';

export type ChatGroup = {
  id: 'needs-you' | 'here' | 'elsewhere' | 'snoozed';
  label: string;
  items: Ticket[];
};

const latestFirst = (a: Ticket, b: Ticket) => b.updatedAt.localeCompare(a.updatedAt);

export const chatGroups = (
  dashboard: Dashboard | undefined,
  place: ChatPlace | undefined,
  now = Date.now(),
): ChatGroup[] => {
  if (!dashboard) return [];

  const { waiting, snoozed } = priorityItems(dashboard, now);
  const placed = new Set([...waiting, ...snoozed].map(({ key }) => key));

  const rest = conversationsOf<Ticket>(dashboard)
    .filter((item) => !placed.has(item.key) && !item.archivedAt)
    .sort(latestFirst);

  const here = place ? rest.filter((item) => isInPlace(item, place)) : [];

  const groups: ChatGroup[] = [
    { id: 'needs-you', label: 'Needs you', items: waiting },
    { id: 'here', label: place?.name ?? 'This project', items: here },
    {
      id: 'elsewhere',
      label: here.length ? 'Other chats' : 'Chats',
      items: rest.filter((item) => !here.includes(item)),
    },
    { id: 'snoozed', label: 'Snoozed', items: snoozed },
  ];

  return groups.filter(({ items }) => items.length);
};

export const latestChat = (dashboard: Dashboard, place: ChatPlace) =>
  conversationsOf<Ticket>(dashboard)
    .filter((item) => !item.archivedAt && isInPlace(item, place))
    .sort(latestFirst)[0];
