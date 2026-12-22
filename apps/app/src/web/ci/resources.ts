import { useQuery } from '@tanstack/react-query';
import { resourceLinks } from '@visor/shared/chats/resources';
import type { Ticket } from '@visor/shared/chats/ticket';

import { sitesQuery } from '~/web/browser/sites';

export const useResourceLinks = (ticket: Ticket) =>
  resourceLinks(
    ticket,
    useQuery({ ...sitesQuery, enabled: Boolean(ticket.services?.length) }).data?.sites ?? [],
  );
