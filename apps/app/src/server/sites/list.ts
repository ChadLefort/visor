import type { ManagedService } from '@visor/shared/managed-services';
import { type Site, siteId } from '@visor/shared/sites';
import type { Ticket } from '@visor/shared/types';

import type { DevServer } from '@/server/browser/dev-servers';

const portOf = (address: string) => Number(URL.parse(address)?.port);

const serviceRun = (item: Ticket, id: string, port: number) =>
  item.services?.find(({ origin, local }) =>
    [origin, local].some((at) => at && siteId(at) === id),
  ) ?? item.phone?.find(({ urls }) => urls.some((url) => portOf(url) === port));

export type ServiceKinds = ReadonlyMap<string, ManagedService['kind']>;

// The owner never opens an API in a browser. A server nothing names as one, like a port Visor
// found on its own or a route to a service no catalogue lists, can't be told apart reliably, so it
// stays.
const isApi = (server: DevServer, items: Ticket[], kinds: ServiceKinds) => {
  const id = siteId(server.url) ?? server.url;

  return (
    (server.service !== undefined && kinds.get(server.service) === 'api') ||
    items.some(({ services }) =>
      services?.some(
        ({ kind, origin, local }) =>
          kind === 'api' && [origin, local].some((at) => at && siteId(at) === id),
      ),
    )
  );
};

export const apiIds = (servers: DevServer[], items: Ticket[], kinds: ServiceKinds) => [
  ...new Set([
    ...servers
      .filter((server) => isApi(server, items, kinds))
      .map((server) => siteId(server.url) ?? server.url),
    ...items.flatMap(({ services }) =>
      (services ?? []).flatMap(({ kind, origin, local }) =>
        kind === 'api' ? [origin, local].flatMap((at) => (at && siteId(at)) || []) : [],
      ),
    ),
  ]),
];

export const shownServers = (servers: DevServer[], items: Ticket[], kinds: ServiceKinds) =>
  servers.filter((server) => !isApi(server, items, kinds));

const ownerOf = (item: Ticket, service: string, local?: string) => ({
  owner: {
    key: item.key,
    label: `${item.key} · ${item.summary}`,
    service,
    ...(local ? { localhost: local } : {}),
  },
});

const phoneAddress = (port: number, items: Ticket[]) =>
  items
    .flatMap(({ phone }) => phone ?? [])
    .flatMap(({ urls }) => urls)
    .find((url) => portOf(url) === port);

type Addresses = (id: string) => string | undefined;

const owned = (id: string, port: number, items: Ticket[]) => {
  for (const item of items) {
    const run = serviceRun(item, id, port);

    if (!run) continue;

    // A server found on its own port is already at its plain localhost address.
    const local = 'local' in run && run.local && siteId(run.local) !== id ? run.local : undefined;

    return ownerOf(item, run.service, local);
  }

  return {};
};

const runningSite = (server: DevServer, items: Ticket[], addressOf: Addresses): Site => {
  const id = siteId(server.url) ?? server.url;
  const address = phoneAddress(server.port, items) ?? addressOf(id);

  return {
    id,
    title: server.title,
    ...(address ? { address } : {}),
    localUrl: server.url,
    running: true,
    ...(server.icon
      ? { icon: `/api/sites/${encodeURIComponent(id)}/icon`, localIcon: server.icon }
      : {}),
    ...owned(id, server.port, items),
  };
};

const stoppedSites = (items: Ticket[], running: Set<string>) =>
  items.flatMap((item) =>
    (item.services ?? []).flatMap(({ service, origin, local, kind }): Site[] => {
      const id = siteId(origin);

      if (!id || kind === 'api' || running.has(id) || (local && running.has(siteId(local) ?? '')))
        return [];

      return [
        { id, title: service, localUrl: origin, running: false, ...ownerOf(item, service, local) },
      ];
    }),
  );

export const listSites = (servers: DevServer[], items: Ticket[], addressOf: Addresses) => {
  const running = servers.map((server) => runningSite(server, items, addressOf));
  const stopped = stoppedSites(items, new Set(running.map(({ id }) => id)));

  return [...running, ...new Map(stopped.map((site) => [site.id, site])).values()];
};
