import { LOOPBACK_HOSTS } from '@visor/shared/network';
import type { Site } from '@visor/shared/sites';
import type { Ticket } from '@visor/shared/types';

import type { DevServer } from '@/server/browser/dev-servers';

/**
 * A site's id, from any of its addresses: its proxy name, or `localhost-<port>` for one on a port,
 * so it can stand as a hostname.
 */
export const siteId = (address: string) => {
  const url = URL.parse(address);

  if (!url) return undefined;

  return LOOPBACK_HOSTS.includes(url.hostname)
    ? `localhost-${url.port || (url.protocol === 'https:' ? 443 : 80)}`
    : url.hostname;
};

const portOf = (address: string) => Number(URL.parse(address)?.port);

// A service is the server at its proxy name, or the one on its port beside it.
const serviceRun = (item: Ticket, id: string, port: number) =>
  item.services?.find(({ origin, local }) => [origin, local].some((at) => at && siteId(at) === id))
    ?.service ?? item.phone?.find(({ urls }) => urls.some((url) => portOf(url) === port))?.service;

// The owner never opens an API in a browser. A server nothing names as one, like a port Visor
// found on its own, can't be told apart reliably, so it stays.
const isApi = (id: string, items: Ticket[]) =>
  items.some(({ services }) =>
    services?.some(
      ({ kind, origin, local }) =>
        kind === 'api' && [origin, local].some((at) => at && siteId(at) === id),
    ),
  );

/** The servers that are sites: every one but the APIs a conversation's workspace runs. */
export const shownServers = (servers: DevServer[], items: Ticket[]) =>
  servers.filter((server) => !isApi(siteId(server.url) ?? server.url, items));

const ownerOf = (item: Ticket, service: string) => ({
  owner: { key: item.key, label: `${item.key} · ${item.summary}`, service },
});

// A client a provider's phone mode serves on the network, which the phone reaches itself.
const phoneAddress = (port: number, items: Ticket[]) =>
  items
    .flatMap(({ phone }) => phone ?? [])
    .flatMap(({ urls }) => urls)
    .find((url) => portOf(url) === port);

/** Where a phone opens a running site, by its id, when Visor has somewhere for it. */
type Addresses = (id: string) => string | undefined;

const owned = (id: string, port: number, items: Ticket[]) => {
  for (const item of items) {
    const service = serviceRun(item, id, port);

    if (service) return ownerOf(item, service);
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

// What a conversation's worktree started that isn't answering now.
const stoppedSites = (items: Ticket[], running: Set<string>) =>
  items.flatMap((item) =>
    (item.services ?? []).flatMap(({ service, origin, local, kind }): Site[] => {
      const id = siteId(origin);

      if (!id || kind === 'api' || running.has(id) || (local && running.has(siteId(local) ?? '')))
        return [];

      return [{ id, title: service, localUrl: origin, running: false, ...ownerOf(item, service) }];
    }),
  );

/** The servers running, each with the conversation that started it, then the ones stopped since. */
export const listSites = (servers: DevServer[], items: Ticket[], addressOf: Addresses) => {
  const running = servers.map((server) => runningSite(server, items, addressOf));
  const stopped = stoppedSites(items, new Set(running.map(({ id }) => id)));

  return [...running, ...new Map(stopped.map((site) => [site.id, site])).values()];
};
