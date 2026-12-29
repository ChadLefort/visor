import { queryOptions } from '@tanstack/react-query';
import { apiPath } from '@visor/shared/api/api-paths';
import type { Ticket } from '@visor/shared/chats/ticket';
import { CI_READ_CACHE_MS } from '@visor/shared/ci/ci-timing';
import { ticketExternalLinksSchema } from '@visor/shared/ci/view';
import { request } from '@visor/ui/api';

import { TICKET_LINKS_KEY } from '~/web/data/query-keys';

type LinkedTicket = Pick<
  Ticket,
  'key' | 'conversationId' | 'stage' | 'pullRequest' | 'linkedTicket'
>;

export const ticketLinksOptions = (ticket: LinkedTicket) =>
  queryOptions({
    queryKey: [
      ...TICKET_LINKS_KEY,
      ticket.key,
      ticket.conversationId,
      ticket.stage,
      ticket.pullRequest?.url ?? null,
      ticket.linkedTicket?.key ?? null,
    ],
    staleTime: CI_READ_CACHE_MS,
    retry: false,
    refetchOnWindowFocus: false,
    refetchOnReconnect: false,
    queryFn: ({ signal }) =>
      request(apiPath('chatLinks', { key: ticket.key }), ticketExternalLinksSchema(ticket.key), {
        signal,
      }),
  });
