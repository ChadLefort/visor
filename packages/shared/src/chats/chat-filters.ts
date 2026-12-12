import { isChat, needsOwner } from './ticket';
import type { ChatOrigin, Ticket } from './ticket';

export type ConversationFilter = {
  id: string;
  label: string;
  group: 'Status' | 'Source' | 'Linked';
  match: 'attention' | 'running' | 'completed' | 'chat' | 'ticket' | 'source' | 'origin' | 'linked';
  origin?: ChatOrigin;
  source?: Ticket['source'];
};

const origin = (id: ChatOrigin, label: string): ConversationFilter => ({
  id,
  label,
  group: 'Source',
  match: 'origin',
  origin: id,
});

const source = (id: Ticket['source'], label: string): ConversationFilter => ({
  id,
  label,
  group: 'Source',
  match: 'source',
  source: id,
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
} as const satisfies Record<string, ConversationFilter>;

const { working, ...chatSources } = CHAT_FILTERS;

// Kinds sit with sources, so Chats and Jira shows both, while Working narrows either.
export const CONVERSATION_FILTERS = {
  chats: { id: 'chats', label: 'Chats', group: 'Source', match: 'chat' },
  tickets: { id: 'tickets', label: 'Tickets', group: 'Source', match: 'ticket' },
  attention: { id: 'attention', label: 'Needs you', group: 'Status', match: 'attention' },
  working,
  done: { id: 'done', label: 'Done', group: 'Status', match: 'completed' },
  jira: source('jira', 'Jira'),
  local: source('local', 'Local'),
  ...chatSources,
} as const satisfies Record<string, ConversationFilter>;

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
      return item.source === filter.source;
    case 'linked':
      return isChat(item) && Boolean(item.linkedTicket ?? item.pullRequest);
    case 'origin':
      return isChat(item) && item.origin === filter.origin;
  }
};
