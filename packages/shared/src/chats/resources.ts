import type { Site } from '../sites/sites';
import { runsOffHost } from './ticket';
import type { Ticket } from './ticket';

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

export const resourceContainers = (ticket: Ticket) =>
  (ticket.links ?? [])
    .filter((link) => link.kind === 'container')
    .map((link) => ({ target: link.target, title: link.title ?? 'Container' }));

export const phoneClients = (ticket: Ticket) =>
  (ticket.services ?? []).filter(
    ({ service, kind }) =>
      ticket.workspace &&
      ticket.branch &&
      !runsOffHost(ticket.workspaceRuntime) &&
      kind === 'client' &&
      !ticket.phone?.some((entry) => entry.service === service),
  );
