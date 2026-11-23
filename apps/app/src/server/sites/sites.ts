import { getLogger } from '@logtape/logtape';
import { conversationsOf } from '@visor/shared/dashboard';
import type { Ticket } from '@visor/shared/types';

import type { DevServer } from '@/server/browser/dev-servers';

import { listSites, type ServiceKinds, shownServers, siteId } from './list';
import { type Mirror, openMirror, type SiteHost } from './mirror';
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

/**
 * The sites the owner can open, each running one mirrored where the phone reaches Visor, and the
 * mirrors kept in step with what each look finds.
 */
const repositoriesOf = (conversations: Conversations, items: Ticket[]) => [
  ...(conversations.projects ?? []).map(({ path }) => path),
  ...items.flatMap(({ repository }) => (repository ? [repository] : [])),
];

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

  const stop = (id: string) => {
    mirrors.get(id)?.mirror.stop();
    mirrors.delete(id);
  };

  const open = (id: string, host: SiteHost, server: DevServer) => {
    try {
      mirrors.set(id, {
        host,
        localUrl: server.url,
        mirror: openMirror(host, { id, port: server.port, localUrl: server.url }, tickets),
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
  };

  const look = async (signal: AbortSignal) => {
    const [all, conversations] = await Promise.all([devServers(signal), dashboard()]);
    const items = conversationsOf(conversations);
    const kinds = await serviceKinds(repositoriesOf(conversations, items));

    const found = shownServers(
      all.filter(({ port }) => port !== Number(own.port)),
      items,
      kinds,
    );

    servers = new Map(found.map((server) => [siteId(server.url) ?? server.url, server]));
    mirrorAll(lan?.() ?? here);

    return { found, items };
  };

  return {
    list: async (signal: AbortSignal) => {
      const { found, items } = await look(signal);

      return listSites(found, items, (id) => mirrors.get(id)?.mirror.address());
    },
    /** A site's server from the latest look, looking again when that one didn't list it. */
    server: async (id: string, signal: AbortSignal) =>
      servers.get(id) ?? (await look(signal)).found.find((server) => siteId(server.url) === id),
    close: () => {
      for (const id of [...mirrors.keys()]) stop(id);
    },
  };
};

export type Sites = ReturnType<typeof createSites>;
