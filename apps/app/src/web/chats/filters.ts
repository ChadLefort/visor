import type { Ticket } from '@visor/shared/types';

import type { FilterDef } from '~/web/shared/filters/filters';

const working: FilterDef<Ticket> = {
  id: 'working',
  label: 'Working',
  group: 'Status',
  test: (chat) => chat.status === 'running',
};

// What started a chat, one group so that choosing a few shows any of them.
const origin = (id: string, label: string, test: FilterDef<Ticket>['test']): FilterDef<Ticket> => ({
  id,
  label,
  group: 'Source',
  test,
});

const yours = origin('yours', 'Yours', (chat) => !chat.origin);
const crons = origin('cron', 'Crons', (chat) => chat.origin === 'cron');
const fromPi = origin('agent', 'From Visor', (chat) => chat.origin === 'agent');
const memoryReviews = origin('memory', 'Memory reviews', (chat) => chat.origin === 'memory');

export const CHAT_FILTERS: FilterDef<Ticket>[] = [
  working,
  yours,
  crons,
  origin('discord', 'Discord', (chat) => chat.origin === 'discord'),
  origin('voice', 'Voice', (chat) => chat.origin === 'voice'),
  origin('heartbeat', 'Heartbeat', (chat) => chat.origin === 'heartbeat'),
  memoryReviews,
  fromPi,
];

// Project chats can link a ticket or pull request; crons, memory reviews and Visor start them on
// their own.
export const PROJECT_CHAT_FILTERS: FilterDef<Ticket>[] = [
  working,
  {
    id: 'linked',
    label: 'Linked',
    group: 'Linked',
    test: (chat) => Boolean(chat.linkedTicket ?? chat.pullRequest),
  },
  yours,
  crons,
  memoryReviews,
  fromPi,
];
