import * as z from 'zod/mini';

import { parsePullUrl } from '../github/github';
import { JIRA_KEY } from '../jira/jira-panel';
import type { Project } from '../projects/projects';
import { SUGGESTED } from '../search';
import type { PlanningEvent } from '../todos/planning';
import { WebUrlsSchema } from '../todos/planning-links';
import type { LinkChoice, LinkKind, PullResult, TicketResult } from './link-choice';
import { offered } from './offer';
import type { ChatResult, LinkOffer, TodoResult } from './offer';

export type LinkItem =
  | { kind: 'todo'; todo: TodoResult }
  | { kind: 'event'; event: PlanningEvent }
  | { kind: 'chat'; chat: ChatResult }
  | { kind: 'ticket'; ticket: TicketResult }
  | { kind: 'pull'; pull: PullResult }
  | { kind: 'project'; project: Project }
  | { kind: 'url'; url: string };

export type LinkGroup = { name: string; kind: LinkKind; items: LinkItem[] };

export type FoundLinks = {
  tickets: TicketResult[];
  pulls: PullResult[];
  events: PlanningEvent[];
  projects: Project[];
};

export const itemChoice = (item: LinkItem): LinkChoice => {
  switch (item.kind) {
    case 'todo':
      return {
        kind: 'todo',
        item: {
          id: item.todo.id,
          title: item.todo.title,
          dueAt: item.todo.dueAt,
          completed: false,
        },
      };
    case 'event':
      return { kind: 'event', item: item.event };
    case 'chat':
      return { kind: 'chat', key: item.chat.key, summary: item.chat.summary };
    case 'ticket':
      return { kind: 'ticket', key: item.ticket.key, summary: item.ticket.summary };
    case 'pull':
      return { kind: 'pull', url: item.pull.url, number: item.pull.number };
    case 'project':
      return { kind: 'project', path: item.project.path, name: item.project.name };
    case 'url':
      return { kind: 'url', url: item.url };
  }
};

export const typedKey = (term: string) => {
  const key = term.toUpperCase();

  return JIRA_KEY.test(key) ? key : '';
};

// A key or a pull request URL pasted whole links as it is, even when search can't find it.
const typedTicket = (term: string, tickets: TicketResult[]): TicketResult[] =>
  JIRA_KEY.test(term) && !tickets.some(({ key }) => key === term)
    ? [{ key: term, summary: '' }]
    : [];

const typedPull = (term: string, pulls: PullResult[]): PullResult[] => {
  const pull = parsePullUrl(term);

  if (!pull || pulls.some(({ url }) => url === term)) return [];

  return [
    {
      url: term,
      number: Number(pull.number),
      repository: `${pull.owner}/${pull.repo}`,
      title: '',
    },
  ];
};

const typedUrl = (term: string) => (z.safeParse(WebUrlsSchema, [term]).success ? [term] : []);

const folded = (text: string) => text.normalize('NFD').replaceAll(/\p{M}/gu, '').toLowerCase();

// The groups with rows, a link pasted whole first, as it's what was meant: a pull request's own row
// before the plain link to it.
const leading = (groups: LinkGroup[], pulls: PullResult[], term: string) => {
  const lead = pulls.some(({ url }) => url === term) ? ['Pull requests', 'Web link'] : ['Web link'];
  const rank = ({ name }: LinkGroup) => (lead.includes(name) ? lead.indexOf(name) : lead.length);

  return groups.filter((group) => group.items.length).toSorted((a, b) => rank(a) - rank(b));
};

export const linkGroups = (offer: LinkOffer, query: string, found: FoundLinks): LinkGroup[] => {
  const kinds = new Set(offered(offer).map(({ kind }) => kind));
  const term = query.trim();
  const matching = (text: string) => !term || folded(text).includes(folded(term));

  const tickets = kinds.has('ticket')
    ? [...typedTicket(term, found.tickets), ...found.tickets]
    : [];

  const pulls = kinds.has('pull') ? [...typedPull(term, found.pulls), ...found.pulls] : [];

  const groups: LinkGroup[] = [
    {
      name: 'Todos',
      kind: 'todo',
      items: (offer.todos ?? [])
        .filter((todo) => matching(todo.title))
        .slice(0, SUGGESTED)
        .map((todo) => ({ kind: 'todo', todo })),
    },
    {
      name: 'Events',
      kind: 'event',
      items: (kinds.has('event') ? found.events : [])
        .filter((event) => matching(event.title))
        .slice(0, SUGGESTED)
        .map((event) => ({ kind: 'event', event })),
    },
    {
      name: 'Chats',
      kind: 'chat',
      items: (offer.chats ?? [])
        .filter((chat) => matching(`${chat.summary} ${chat.key} ${chat.repository ?? ''}`))
        .map((chat) => ({ kind: 'chat', chat })),
    },
    {
      name: 'Tickets',
      kind: 'ticket',
      items: tickets.map((ticket) => ({ kind: 'ticket', ticket })),
    },
    { name: 'Pull requests', kind: 'pull', items: pulls.map((pull) => ({ kind: 'pull', pull })) },
    {
      name: 'Web link',
      kind: 'url',
      items: (kinds.has('url') ? typedUrl(term) : []).map((url) => ({ kind: 'url', url })),
    },
    {
      name: 'Projects',
      kind: 'project',
      items: (kinds.has('project') ? found.projects : [])
        .filter((project) => matching(`${project.name} ${project.path}`))
        .slice(0, SUGGESTED)
        .map((project) => ({ kind: 'project', project })),
    },
  ];

  return leading(groups, pulls, term);
};
