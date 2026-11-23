import { useQuery } from '@tanstack/react-query';
import type { Site } from '@visor/shared/sites';
import type { Ticket } from '@visor/shared/types';

import { sitesQuery } from '@/web/browser/sites';

// The sites a conversation's worktree runs, as the server lists them, which leaves out its APIs.
export const resourceLinks = (ticket: Ticket, sites: readonly Site[]) => [
  ...sites
    .filter(({ owner }) => owner?.key === ticket.key)
    .flatMap(({ localUrl, title, owner }) => {
      const name = owner?.service ?? title;

      return [
        { target: localUrl, title: name },
        ...(owner?.localhost ? [{ target: owner.localhost, title: `${name} on localhost` }] : []),
      ];
    }),
  ...(ticket.phone ?? []).flatMap(({ service, urls }) =>
    urls.map((target) => ({ target, title: `${service} on phone` })),
  ),
  ...(ticket.links ?? [])
    .filter((link) => link.kind === 'url')
    .map((link) => ({ target: link.target, title: link.title ?? new URL(link.target).hostname })),
];

export const useResourceLinks = (ticket: Ticket) =>
  resourceLinks(
    ticket,
    useQuery({ ...sitesQuery, enabled: Boolean(ticket.services?.length) }).data?.sites ?? [],
  );

export const resourceContainers = (ticket: Ticket) => [
  ...(ticket.container ? [{ target: ticket.container.project, title: 'Dev container' }] : []),
  ...(ticket.links ?? [])
    .filter((link) => link.kind === 'container')
    .map((link) => ({ target: link.target, title: link.title ?? 'Container' })),
];
