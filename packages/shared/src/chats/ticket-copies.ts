import { pullLabel } from '../github/pull-label';
import { ticketPulls } from '../home/dashboard';
import type { Ticket } from './ticket';

type TicketCopy = { id: string; label: string } & (
  { what: 'name' | 'link'; text: string } | { what: 'ticket-link' }
);

export const ticketCopies = (
  ticket: Pick<Ticket, 'key' | 'source' | 'pullRequest' | 'pullRequests'>,
): TicketCopy[] => {
  const pulls = ticketPulls(ticket);

  return [
    ...(ticket.source === 'jira'
      ? [
          { id: 'copy-key', label: 'Copy ticket key', what: 'name' as const, text: ticket.key },
          { id: 'copy-link', label: 'Copy ticket link', what: 'ticket-link' as const },
        ]
      : []),
    ...pulls.flatMap((pull, index): TicketCopy[] => [
      {
        id: `copy-pull-number-${index}`,
        label: `Copy ${pullLabel(pull, pulls)} number`,
        what: 'name',
        text: `#${pull.number}`,
      },
      {
        id: `copy-pull-link-${index}`,
        label: `Copy ${pullLabel(pull, pulls)} link`,
        what: 'link',
        text: pull.url,
      },
    ]),
  ];
};
