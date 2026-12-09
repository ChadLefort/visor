import type { ChatOrigin, Ticket } from '../types';

export type ChatFilter = {
  id: string;
  label: string;
  group: 'Status' | 'Source' | 'Linked';
  match: 'running' | 'origin' | 'linked';
  origin?: ChatOrigin;
};

type ChatFacts = Pick<Ticket, 'status' | 'origin' | 'linkedTicket' | 'pullRequest'>;

const origin = (id: ChatOrigin, label: string): ChatFilter => ({
  id,
  label,
  group: 'Source',
  match: 'origin',
  origin: id,
});

export const CHAT_FILTERS = {
  working: { id: 'working', label: 'Working', group: 'Status', match: 'running' },
  yours: { id: 'yours', label: 'Yours', group: 'Source', match: 'origin' },
  cron: origin('cron', 'Crons'),
  discord: origin('discord', 'Discord'),
  voice: origin('voice', 'Voice'),
  heartbeat: origin('heartbeat', 'Heartbeat'),
  memory: origin('memory', 'Memory reviews'),
  agent: origin('agent', 'From Visor'),
  linked: { id: 'linked', label: 'Linked', group: 'Linked', match: 'linked' },
} as const satisfies Record<string, ChatFilter>;

export const keepsChat = (filter: ChatFilter, chat: ChatFacts) => {
  if (filter.match === 'running') return chat.status === 'running';

  if (filter.match === 'linked') return Boolean(chat.linkedTicket ?? chat.pullRequest);

  return chat.origin === filter.origin;
};
