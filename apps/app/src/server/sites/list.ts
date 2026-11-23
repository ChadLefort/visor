import { LOOPBACK_HOSTS } from '@visor/shared/network';
import type { Site } from '@visor/shared/sites';
import type { Ticket } from '@visor/shared/types';

import type { DevServer } from '@/server/browser/dev-servers';

const SITES_PATH = '/api/sites';

/** Where the phone reaches a site through Visor. */
const sitePath = (id: string) => `${SITES_PATH}/${encodeURIComponent(id)}/proxy`;

/** Whether a request is for a site's pages through Visor, which carry the site's own headers. */
export const isSiteProxyPath = (path: string) =>
  new RegExp(`^${SITES_PATH}/[^/]+/proxy(?:/|$)`).test(path);

/**
 * A site's id, from any of its addresses: its proxy name, or `localhost-<port>` for one on a port,
 * so it can stand as a hostname in the phone's site URLs.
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
const runs = (item: Ticket, id: string, port: number) =>
  Boolean(
    item.services?.some(({ origin, local }) =>
      [origin, local].some((at) => at && siteId(at) === id),
    ) || item.phone?.some(({ urls }) => urls.some((url) => portOf(url) === port)),
  );

const ownerOf = (item: Ticket | undefined) =>
  item ? { owner: { key: item.key, label: `${item.key} · ${item.summary}` } } : {};

// A client a provider's phone mode serves on the network, which the phone reaches itself.
const phoneAddress = (port: number, items: Ticket[]) =>
  items
    .flatMap(({ phone }) => phone ?? [])
    .flatMap(({ urls }) => urls)
    .find((url) => portOf(url) === port);

const runningSite = (server: DevServer, items: Ticket[]): Site => {
  const id = siteId(server.url) ?? server.url;
  const phone = phoneAddress(server.port, items);

  return {
    id,
    title: server.title,
    url: server.url,
    open: phone ? { kind: 'direct', url: phone } : { kind: 'proxied', path: sitePath(id) },
    running: true,
    ...(server.icon
      ? { icon: `${SITES_PATH}/${encodeURIComponent(id)}/icon`, localIcon: server.icon }
      : {}),
    ...ownerOf(items.find((item) => runs(item, id, server.port))),
  };
};

// What a conversation's worktree started that isn't answering now.
const stoppedSites = (items: Ticket[], running: Set<string>) =>
  items.flatMap((item) =>
    (item.services ?? []).flatMap(({ service, origin, local }): Site[] => {
      const id = siteId(origin);

      if (!id || running.has(id) || (local && running.has(siteId(local) ?? ''))) return [];

      return [
        {
          id,
          title: service,
          url: origin,
          open: { kind: 'proxied', path: sitePath(id) },
          running: false,
          ...ownerOf(item),
        },
      ];
    }),
  );

/** The servers running, each with the conversation that started it, then the ones stopped since. */
export const listSites = (servers: DevServer[], items: Ticket[]) => {
  const running = servers.map((server) => runningSite(server, items));
  const stopped = stoppedSites(items, new Set(running.map(({ id }) => id)));

  return [...running, ...new Map(stopped.map((site) => [site.id, site])).values()];
};
