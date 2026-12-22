import type { Ticket } from '../chats/ticket';
import type { LinkChoice, LinkKind } from './link-choice';

export type TodoResult = { id: string; title: string; dueAt?: string };

export type ChatResult = Pick<Ticket, 'key' | 'summary' | 'repository' | 'updatedAt'>;

/** What a place lets you link. Todos and chats come from the place, which knows which it can take; `pulls: false` leaves pull requests out of `work`. */
export type LinkOffer = {
  work?: boolean;
  pulls?: boolean;
  events?: boolean;
  projects?: boolean;
  web?: boolean;
  todos?: TodoResult[];
  chats?: ChatResult[];
};

export const chatOffer = (
  todos: readonly (TodoResult & { completedAt?: string })[],
): LinkOffer => ({
  work: true,
  events: true,
  todos: todos.filter(({ completedAt }) => !completedAt),
});

export type Linked = Partial<Record<LinkKind, readonly string[]>>;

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

const linkedValue = (choice: LinkChoice) => {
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

export const linkedId = (choice: LinkChoice) => `${choice.kind}:${linkedValue(choice)}`;

export const offered = (offer: LinkOffer) => KINDS.filter(({ kind }) => OFFERS[kind](offer));

const listed = (words: string[], last: string) =>
  words.length < 2 ? (words[0] ?? '') : `${words.slice(0, -1).join(', ')} ${last} ${words.at(-1)}`;

export const linkNoun = (offer: LinkOffer) =>
  listed(
    offered(offer).map(({ many }) => many),
    'and',
  );

/** A phone fits two kinds in the prompt; with more, the title above already names them. */
export const linkPrompt = (offer: LinkOffer) =>
  offered(offer).length > 2 ? 'Search' : `Search ${linkNoun(offer)}`;

export const linkTitle = (offer: LinkOffer) => {
  const kinds = listed(
    offered(offer).map(({ one }) => one),
    'or',
  );

  return `Link ${/^[aeiou]/.test(kinds) ? 'an' : 'a'} ${kinds}`;
};
