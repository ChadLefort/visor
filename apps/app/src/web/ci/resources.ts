import type { Ticket } from '@visor/shared/types';

export const resourceLinks = (ticket: Ticket) => [
  ...(ticket.services ?? []).flatMap(({ service, origin, local }) => [
    { target: origin, title: service },
    ...(local ? [{ target: local, title: `${service} on localhost` }] : []),
  ]),
  ...(ticket.phone ?? []).flatMap(({ service, urls }) =>
    urls.map((target) => ({ target, title: `${service} on phone` })),
  ),
  ...(ticket.links ?? [])
    .filter((link) => link.kind === 'url')
    .map((link) => ({ target: link.target, title: link.title ?? new URL(link.target).hostname })),
];

export const resourceContainers = (ticket: Ticket) => [
  ...(ticket.container ? [{ target: ticket.container.project, title: 'Dev container' }] : []),
  ...(ticket.links ?? [])
    .filter((link) => link.kind === 'container')
    .map((link) => ({ target: link.target, title: link.title ?? 'Container' })),
];
