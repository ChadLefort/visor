import { getLogger } from '@logtape/logtape';
import { conversationsOf } from '@visor/shared/dashboard';
import { LOOPBACK_HOSTS } from '@visor/shared/network';
import { siteId } from '@visor/shared/sites';
import type { Ticket } from '@visor/shared/types';

import type { DevServer } from '@/server/browser/dev-servers';

import { apiIds, listSites, type ServiceKinds, shownServers } from './list';
import { type Mirror, openMirror, type SiteHost, type SiteOrigins } from './mirror';
import { createSiteTickets } from './tickets';

const logger = getLogger(['visor', 'sites']);

type Conversations = {
  tickets: readonly Ticket[];
  chats?: readonly Ticket[];
  projects?: readonly { path: string }[];
};

type SitesOptions = {
  devServers: (signal: AbortSignal) => Promise<DevServer[]>;
  dashboard: () => Promise<Conversations>;
  /** This Visor's own origin, whose port a site never is, and where sites go without LAN sharing. */
  origin: string;
  /** Where the phone reaches Visor while LAN sharing is on. */
  lan?: () => SiteHost | undefined;
  /** The kinds of the managed services the repositories given run, for the proxy's routes. */
  serviceKinds?: (repos: Iterable<string>) => Promise<ServiceKinds>;
};

type Mirrored = { host: SiteHost; localUrl: string; mirror: Mirror };

// Each address a page may name a site by on its computer: loopback has several names.
const localOrigins = (localUrl: string) => {
  const { protocol, hostname, port, origin } = new URL(localUrl);

  if (!LOOPBACK_HOSTS.includes(hostname)) return [origin];

  return [
    ...new Set(
      LOOPBACK_HOSTS.flatMap((name) => URL.parse(`${protocol}//${name}:${port}`)?.origin ?? []),
    ),
  ];
};

const originsOf = (mirrors: Map<string, Mirrored>): SiteOrigins => {
  const mirrored = [...mirrors.values()];

  return {
    mirrors: new Map(
      mirrored.flatMap(({ localUrl, mirror }) =>
        localOrigins(localUrl).map((local) => [local, mirror.origin] as const),
      ),
    ),
    locals: new Map(
      mirrored.map(({ localUrl, mirror }) => [mirror.origin, new URL(localUrl).origin]),
    ),
  };
};

const repositoriesOf = (conversations: Conversations, items: Ticket[]) => [
  ...(conversations.projects ?? []).map(({ path }) => path),
  ...items.flatMap(({ repository }) => (repository ? [repository] : [])),
];

/**
 * The sites the owner can open, and every server running mirrored where the phone reaches Visor, APIs
 * too, which the list leaves out but their clients call. The mirrors keep in step with each look.
 */
export const createSites = ({
  devServers,
  dashboard,
  origin,
  lan,
  serviceKinds = async () => new Map(),
}: SitesOptions) => {
  const own = new URL(origin);
  const here: SiteHost = { address: own.hostname, hostname: own.hostname };
  const mirrors = new Map<string, Mirrored>();
  const tickets = createSiteTickets();
  let servers = new Map<string, DevServer>();
  let origins: SiteOrigins = { mirrors: new Map(), locals: new Map() };
  const signing = { tickets, origins: () => origins };

  const stop = (id: string) => {
    mirrors.get(id)?.mirror.stop();
    mirrors.delete(id);
  };

  const open = (id: string, host: SiteHost, server: DevServer) => {
    try {
      mirrors.set(id, {
        host,
        localUrl: server.url,
        mirror: openMirror(host, { id, port: server.port, localUrl: server.url }, signing),
      });
    } catch (error) {
      logger.warn('{id} could not be mirrored for the phone: {error}', { id, error });
    }
  };

  // A stopped server's mirror goes, and every one moves when the phone's way to Visor does.
  const mirrorAll = (host: SiteHost) => {
    for (const [id, { host: at, localUrl }] of mirrors)
      if (servers.get(id)?.url !== localUrl || !Bun.deepEquals(at, host)) stop(id);

    for (const [id, server] of servers) if (!mirrors.has(id)) open(id, host, server);

    origins = originsOf(mirrors);
  };

  const look = async (signal: AbortSignal) => {
    const [all, conversations] = await Promise.all([devServers(signal), dashboard()]);
    const items = conversationsOf(conversations);
    const kinds = await serviceKinds(repositoriesOf(conversations, items));

    const running = all.filter(({ port }) => port !== Number(own.port));

    servers = new Map(running.map((server) => [siteId(server.url) ?? server.url, server]));
    mirrorAll(lan?.() ?? here);

    return {
      found: shownServers(running, items, kinds),
      apis: apiIds(running, items, kinds),
      running,
      items,
    };
  };

  return {
    /** The sites to list, and where each server's local origins are mirrored, for a page's calls. */
    list: async (signal: AbortSignal) => {
      const { found, apis, items } = await look(signal);

      return {
        sites: listSites(found, items, (id) => mirrors.get(id)?.mirror.address()),
        apis,
        origins: Object.fromEntries(origins.mirrors),
      };
    },
    /** A site's server from the latest look, looking again when that one didn't list it. */
    server: async (id: string, signal: AbortSignal) =>
      servers.get(id) ?? (await look(signal)).running.find((server) => siteId(server.url) === id),
    close: () => {
      for (const id of [...mirrors.keys()]) stop(id);
    },
  };
};

export type Sites = ReturnType<typeof createSites>;
