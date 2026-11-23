import { conversationsOf } from '@visor/shared/dashboard';
import type { Ticket } from '@visor/shared/types';

import type { DevServer } from '@/server/browser/dev-servers';

import { listSites, siteId } from './list';

type Conversations = { tickets: readonly Ticket[]; chats?: readonly Ticket[] };

/**
 * The sites the owner can open, and the running server behind each, which the proxy alone reaches.
 * `origin` is this Visor's own, whose port a site never is.
 */
export const createSites = (
  devServers: (signal: AbortSignal) => Promise<DevServer[]>,
  dashboard: () => Promise<Conversations>,
  origin: string,
) => {
  const ownPort = Number(new URL(origin).port);
  let servers = new Map<string, DevServer>();

  const look = async (signal: AbortSignal) => {
    const found = (await devServers(signal)).filter(({ port }) => port !== ownPort);

    servers = new Map(found.map((server) => [siteId(server.url) ?? server.url, server]));

    return found;
  };

  return {
    list: async (signal: AbortSignal) =>
      listSites(await look(signal), conversationsOf(await dashboard())),
    /** A site's server from the latest look, looking again when that one didn't list it. */
    server: async (id: string, signal: AbortSignal) =>
      servers.get(id) ?? (await look(signal)).find((server) => siteId(server.url) === id),
  };
};

export type Sites = ReturnType<typeof createSites>;
