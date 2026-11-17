import type { Ticket } from '@visor/shared/types';

import type { LinkKind } from './useLinkSearch';

/** An open to-do the picker can offer. */
export type TodoResult = { id: string; title: string; dueAt?: string };

/**
 * What a place lets you link. Tickets and pull requests (`work`, with `pulls: false` for tickets
 * alone), events, this instance's projects and a typed web link (`web`) the picker finds itself;
 * to-dos and chats come from the place, which knows which it can take.
 */
export type LinkOffer = {
  work?: boolean;
  pulls?: false;
  events?: boolean;
  projects?: boolean;
  web?: boolean;
  todos?: TodoResult[];
  chats?: Ticket[];
};

/**
 * What's linked already, by ticket key, pull request URL, to-do or event id, chat key, project path
 * and web link.
 */
export type Linked = Partial<Record<LinkKind, readonly string[]>>;

// The kinds in the order the picker lists them, with how its title and search name each.
const KINDS = [
  { kind: 'todo', one: 'to-do', many: 'to-dos' },
  { kind: 'event', one: 'event', many: 'events' },
  { kind: 'chat', one: 'chat', many: 'chats' },
  { kind: 'ticket', one: 'ticket', many: 'tickets' },
  { kind: 'pull', one: 'pull request', many: 'pull requests' },
  { kind: 'project', one: 'project', many: 'projects' },
  { kind: 'url', one: 'web link', many: 'web links' },
] as const;

const OFFERS = {
  todo: (offer: LinkOffer) => Boolean(offer.todos),
  event: (offer: LinkOffer) => offer.events,
  chat: (offer: LinkOffer) => Boolean(offer.chats),
  ticket: (offer: LinkOffer) => offer.work,
  pull: (offer: LinkOffer) => offer.work && offer.pulls !== false,
  project: (offer: LinkOffer) => offer.projects,
  url: (offer: LinkOffer) => offer.web,
} satisfies Record<LinkKind, (offer: LinkOffer) => boolean | undefined>;

export const offered = (offer: LinkOffer) => KINDS.filter(({ kind }) => OFFERS[kind](offer));

/** "a, b or c" and "a, b and c". */
export const listed = (words: string[], last: string) =>
  words.length < 2 ? (words[0] ?? '') : `${words.slice(0, -1).join(', ')} ${last} ${words.at(-1)}`;
