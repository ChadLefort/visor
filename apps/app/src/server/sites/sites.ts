import { getLogger } from '@logtape/logtape';
import type { Ticket } from '@visor/shared/chats/ticket';
import { conversationsOf } from '@visor/shared/home/dashboard';
import { LOOPBACK_HOSTS } from '@visor/shared/network';
import { siteId } from '@visor/shared/sites/sites';
import type { SiteList } from '@visor/shared/sites/sites';

import type { DevServer } from '~/server/browser/dev-servers';

import { apiIds, listSites, shownServers } from './list';
import type { ServiceKinds } from './list';
import { openMirror } from './mirror';
import type { Mirror, SiteHost, SiteOrigins } from './mirror';
import { createSiteTickets } from './tickets';

const logger = getLogger(['visor', 'sites']);

type SitesOptions = {
  devServers: (signal: AbortSignal) => Promise<DevServer[]>;
  conversations: () => Promise<{ tickets: readonly Ticket[]; chats?: readonly Ticket[] }>;
  projects: () => Promise<string[]>;
  origin: string;
  lan: () => SiteHost | undefined;
  serviceKinds: (repos: Iterable<string>) => Promise<ServiceKinds>;
};

type Mirrored = { host: SiteHost; localUrl: string; mirror: Mirror };

// Each address a page may name a site by on its computer: loopback has several names.
const localOrigins = (localUrl: string) => {
  const { protocol, hostname, port, origin } = new URL(localUrl);

  if (!LOOPBACK_HOSTS.includes(hostname)) {
    return [origin];
  }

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

const readBoard = async ({ conversations, projects }: SitesOptions) => {
  const [board, paths] = await Promise.all([conversations(), projects()]);
  const items = conversationsOf(board);

  return {
    items,
    repositories: [
      ...paths,
      ...items.flatMap(({ repository }) => (repository ? [repository] : [])),
    ],
  };
};

export const createSites = (options: SitesOptions) => {
  const { devServers, origin, lan, serviceKinds } = options;
  const own = new URL(origin);
  const here: SiteHost = { address: own.hostname, hostname: own.hostname };
  const mirrors = new Map<string, Mirrored>();
  const tickets = createSiteTickets();
  let servers = new Map<string, DevServer>();
  let origins: SiteOrigins = { mirrors: new Map(), locals: new Map() };
  const signing = { tickets, origins: () => origins };

  const stop = (id: string) => {
    void mirrors.get(id)?.mirror.stop();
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

  const mirrorAll = (host: SiteHost) => {
    for (const [id, { host: at, localUrl }] of mirrors) {
      if (servers.get(id)?.url !== localUrl || !Bun.deepEquals(at, host)) {
        stop(id);
      }
    }

    for (const [id, server] of servers) {
      if (!mirrors.has(id)) {
        open(id, host, server);
      }
    }

    origins = originsOf(mirrors);
  };

  const look = async (signal: AbortSignal) => {
    const [all, { items, repositories }] = await Promise.all([
      devServers(signal),
      readBoard(options),
    ]);

    const kinds = await serviceKinds(repositories);

    const running = all.filter(({ port }) => port !== Number(own.port));

    servers = new Map(running.map((server) => [siteId(server.url) ?? server.url, server]));
    mirrorAll(lan() ?? here);

    return {
      found: shownServers(running, items, kinds),
      apis: apiIds(running, items, kinds),
      items,
    };
  };

  return {
    list: async (signal: AbortSignal): Promise<SiteList> => {
      const { found, apis, items } = await look(signal);

      return {
        sites: listSites(found, items, (id) => mirrors.get(id)?.mirror.address()),
        apis,
        origins: Object.fromEntries(origins.mirrors),
      };
    },
    server: async (id: string, signal: AbortSignal) => {
      if (!servers.has(id)) {
        await look(signal);
      }

      return servers.get(id);
    },
    endSessions: () => tickets.revoke(),
    close: () => {
      for (const id of mirrors.keys()) {
        stop(id);
      }
    },
  };
};

export type Sites = ReturnType<typeof createSites>;
