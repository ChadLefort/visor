import type { Ticket } from '@visor/shared/types';

import type { LinkChoice, LinkKind } from './link-choice';

/** An open todo the picker can offer. */
export type TodoResult = { id: string; title: string; dueAt?: string };

/** A chat the picker can offer, with what its row and filter read. */
export type ChatResult = Pick<Ticket, 'key' | 'summary' | 'repository' | 'updatedAt'>;

/**
 * What a place lets you link. Tickets and pull requests (`work`, with `pulls: false` for tickets
 * alone), events, this instance's projects and a typed web link (`web`) the picker finds itself;
 * todos and chats come from the place, which knows which it can take.
 */
export type LinkOffer = {
  work?: boolean;
  pulls?: boolean;
  events?: boolean;
  projects?: boolean;
  web?: boolean;
  todos?: TodoResult[];
  chats?: ChatResult[];
};

/**
 * What's linked already, by ticket key, pull request URL, todo or event id, chat key, project path
 * and web link.
 */
export type Linked = Partial<Record<LinkKind, readonly string[]>>;

// The kinds in the order the picker lists them, with how its title and search name each.
const KINDS = [
  { kind: 'todo', one: 'todo', many: 'todos' },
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

/** What `Linked` lists a choice by: a ticket's key, a pull request's URL, an item's id and so on. */
export const linkedValue = (choice: LinkChoice) => {
  switch (choice.kind) {
    case 'ticket':
    case 'chat':
      return choice.key;
    case 'pull':
    case 'url':
      return choice.url;
    case 'todo':
    case 'event':
      return choice.item.id;
    case 'project':
      return choice.path;
  }
};

/** A choice as `kind:value`, the way a place's chips name what they link. */
export const linkedId = (choice: LinkChoice) => `${choice.kind}:${linkedValue(choice)}`;

export const offered = (offer: LinkOffer) => KINDS.filter(({ kind }) => OFFERS[kind](offer));

/** "a, b or c" and "a, b and c". */
const listed = (words: string[], last: string) =>
  words.length < 2 ? (words[0] ?? '') : `${words.slice(0, -1).join(', ')} ${last} ${words.at(-1)}`;

/** "tickets and pull requests": what the picker searches. */
export const linkNoun = (offer: LinkOffer) =>
  listed(
    offered(offer).map(({ many }) => many),
    'and',
  );

/** The search field's prompt. A phone fits two kinds; with more, the title above already names them. */
export const linkPrompt = (offer: LinkOffer) =>
  offered(offer).length > 2 ? 'Search' : `Search ${linkNoun(offer)}`;

/** "Link a chat", "Link an event, ticket or project": what the "+ Link" button does. */
export const linkTitle = (offer: LinkOffer) => {
  const kinds = listed(
    offered(offer).map(({ one }) => one),
    'or',
  );

  return `Link ${/^[aeiou]/.test(kinds) ? 'an' : 'a'} ${kinds}`;
};
