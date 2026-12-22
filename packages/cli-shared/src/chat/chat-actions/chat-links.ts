import type { ChatLinkChange } from '@visor/shared/chats/chat-links';
import { chatTickets } from '@visor/shared/chats/chats';
import type { Ticket } from '@visor/shared/chats/ticket';
import { pullLabel } from '@visor/shared/github/pull-label';
import { linksOf, ticketPulls } from '@visor/shared/home/dashboard';
import type { LinkChoice } from '@visor/shared/link-picker/link-choice';
import { itemChoice, linkGroups } from '@visor/shared/link-picker/link-groups';
import type { FoundLinks, LinkItem } from '@visor/shared/link-picker/link-groups';
import { linkedId } from '@visor/shared/link-picker/offer';
import type { LinkOffer } from '@visor/shared/link-picker/offer';

export const CHAT_LINKS: LinkOffer = { work: true };

export type LinkRow = {
  id: string;
  group: string;
  label: string;
  detail?: string;
  kind: 'ticket' | 'pull';
  change: (set: boolean) => ChatLinkChange;
};

const changeOf = (choice: LinkChoice): LinkRow['change'] | undefined => {
  if (choice.kind === 'ticket') return (set) => ({ ...choice, set });

  if (choice.kind === 'pull') return (set) => ({ kind: 'pull', url: choice.url, set });

  return undefined;
};

const named = (item: LinkItem) => {
  if (item.kind === 'ticket') {
    const { key, summary, status } = item.ticket;

    return { label: `${key}  ${summary}`, detail: status };
  }

  if (item.kind !== 'pull') return { label: '' };

  const { url, number, title } = item.pull;

  return { label: `${pullLabel({ url, number })}  ${title}` };
};

export const foundRows = (query: string, found: Pick<FoundLinks, 'tickets' | 'pulls'>) =>
  linkGroups(CHAT_LINKS, query, { ...found, events: [], projects: [] }).flatMap(({ name, items }) =>
    items.flatMap((item): LinkRow[] => {
      const choice = itemChoice(item);
      const change = changeOf(choice);

      if (!change || (item.kind !== 'ticket' && item.kind !== 'pull')) return [];

      return [{ id: linkedId(choice), group: name, kind: item.kind, change, ...named(item) }];
    }),
  );

export const linkedRows = (ticket: Ticket): LinkRow[] => {
  const pulls = ticketPulls(ticket);

  return [
    ...chatTickets(ticket).map(({ key, summary }): LinkRow => ({
      id: linkedId({ kind: 'ticket', key }),
      group: 'Linked',
      kind: 'ticket',
      label: `${key}  ${summary ?? ''}`,
      change: (set) => ({ kind: 'ticket', key, summary, set }),
    })),
    ...pulls.map((pull): LinkRow => ({
      id: linkedId({ kind: 'pull', ...pull }),
      group: 'Linked',
      kind: 'pull',
      label: pullLabel(pull, pulls),
      change: (set) => ({ kind: 'pull', url: pull.url, set }),
    })),
  ];
};

export const fixedLinks = (ticket: Ticket) =>
  new Set(linksOf(ticket).pulls.flatMap(({ id, fixed }) => (fixed ? [`pull:${id}`] : [])));
