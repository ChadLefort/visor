import type { Ticket } from '@visor/shared/types';

import type { LinkKind } from './useLinkSearch';

/** An open to-do the picker can offer. */
export type TodoResult = { id: string; title: string; dueAt?: string };

/**
 * What a place lets you link. Tickets and pull requests (`work`) and events the picker finds
 * itself; to-dos and chats come from the place, which knows which it can take.
 */
export type LinkOffer = {
  work?: boolean;
  events?: boolean;
  todos?: TodoResult[];
  chats?: Ticket[];
};

/** What's linked already, by ticket key, pull request URL, to-do or event id and chat key. */
export type Linked = Partial<Record<LinkKind, readonly string[]>>;

// The kinds in the order the picker lists them, with how its title and search name each.
const KINDS = [
  { kind: 'todo', one: 'to-do', many: 'to-dos' },
  { kind: 'event', one: 'event', many: 'events' },
  { kind: 'chat', one: 'chat', many: 'chats' },
  { kind: 'ticket', one: 'ticket', many: 'tickets' },
  { kind: 'pull', one: 'pull request', many: 'pull requests' },
] as const;

export const offered = (offer: LinkOffer) =>
  KINDS.filter(({ kind }) => {
    if (kind === 'ticket' || kind === 'pull') return offer.work;

    if (kind === 'event') return offer.events;

    return Boolean(offer[kind === 'todo' ? 'todos' : 'chats']);
  });

/** "a, b or c" and "a, b and c". */
export const listed = (words: string[], last: string) =>
  words.length < 2 ? (words[0] ?? '') : `${words.slice(0, -1).join(', ')} ${last} ${words.at(-1)}`;
