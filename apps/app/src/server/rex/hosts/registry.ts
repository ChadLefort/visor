import { getLogger } from '@logtape/logtape';
import { instanceColor } from '@visor/shared/link/instances';
import type { RexSessions } from '@visor/shared/rex/rex';
import { TERMINAL_LIMITS } from '@visor/shared/terminal/terminals';

import type { RexHostEntry } from '~/server/rex/bridge';
import type { RexRoutesBridge } from '~/server/rex/bridge-route';
import { RexError, rexFailure } from '~/server/rex/control';
import type { RexPart } from '~/server/rex/stream';

import { hostResult, hostSessions, isBlock, printable } from './answers';
import { createConnections, PROBLEMS, sameHost } from './connections';
import type { Connection, RexHostsReach } from './connections';
import { endpointKey, firstEndpoint, shortHash } from './endpoint';
import type { RexEndpoint } from './endpoint';

const logger = getLogger(['visor', 'rex', 'hosts']);

const LIST_MS = 5000;
const DEADLINE_MS = 12_000;
const MAX_HOSTS = 16;
const NAME = 40;

const HOST_ID = /^host:[0-9a-f-]{36}$/;

type RexHost = {
  id: string;
  name: string;
  icon: 'server' | 'desktop' | 'laptop' | null;
  color: string;
  key: string;
  rex: RexSessions | null;
  problem: string | null;
};

type Listed = Omit<RexHost, 'rex' | 'problem'> & { endpoint?: RexEndpoint };

const iconOf = (icon: string | null | undefined): RexHost['icon'] => {
  if (icon === 'server.rack') return 'server';

  if (icon === 'desktopcomputer') return 'desktop';

  return icon?.startsWith('macbook') || icon?.startsWith('laptop') ? 'laptop' : null;
};

const listed = (entry: RexHostEntry): Listed[] => {
  if (!HOST_ID.test(entry.id)) return [];

  const name = printable(entry.label ?? '', NAME) || 'Rex host';
  const endpoint = firstEndpoint(entry.endpoints ?? []);

  return [
    {
      id: entry.id,
      name,
      icon: iconOf(entry.icon),
      color: instanceColor({ name }),
      key: endpoint ? endpointKey(endpoint) : shortHash(entry.id),
      ...(endpoint ? { endpoint } : {}),
    },
  ];
};

const unreadableAddress = (name: string) => `Visor can't read ${name}'s Rex address.`;

const UNEXPECTED = "Rex's answer isn't one Visor understands.";

// oxlint-disable-next-line visor/comments
// A host's Rex writes its own error text, so the phone gets Visor's words for the code instead.
const HOST_ERRORS: Record<string, string> = {
  timeout: "Rex didn't answer.",
  closed: 'Rex closed the connection.',
  unexpected: UNEXPECTED,
};

const hosted = async <T>(work: () => Promise<T>) => {
  try {
    return await work();
  } catch (error) {
    const { code } = rexFailure(error);
    const known = Object.hasOwn(HOST_ERRORS, code) ? HOST_ERRORS[code] : undefined;

    throw known
      ? new RexError(code, known)
      : new RexError('refused', "The host's Rex couldn't do that.");
  }
};

const sized = (cols: number, rows: number) =>
  Number.isInteger(cols) &&
  Number.isInteger(rows) &&
  cols >= TERMINAL_LIMITS.cols.min &&
  cols <= TERMINAL_LIMITS.cols.max &&
  rows >= TERMINAL_LIMITS.rows.min &&
  rows <= TERMINAL_LIMITS.rows.max;

const fits = (part: RexPart) => part.type !== 'resize' || sized(part.cols, part.rows);

const screenOf = async (bridge: Connection['bridge'], session: string, block: string) => {
  const screen = await bridge.screen(session, block);

  if (!sized(screen.columns, screen.rows)) {
    throw new RexError('unexpected', UNEXPECTED);
  }

  return screen;
};

type Hold = (id: string, connection: Connection, dropped: () => void) => () => void;

const hostBridge = (id: string, connection: Connection, hold: Hold): RexRoutesBridge => {
  const { bridge } = connection;

  return {
    sessions: async () => hostSessions(await hosted(bridge.sessions)),
    watch: (listener) => {
      let stop = () => {};

      const release = hold(id, connection, () => {
        release();
        stop();
        listener.ended();
      });

      stop = bridge.watch({
        status: (block, status, session) => {
          if (isBlock(block)) listener.status(block, status, session);
        },
        program: (block, session) => {
          if (isBlock(block)) listener.program?.(block, session);
        },
        ended: () => {
          release();
          listener.ended();
        },
      });

      return () => {
        release();
        stop();
      };
    },
    follow: (session, block, listener) => {
      let stop = () => {};

      const release = hold(id, connection, () => {
        release();
        stop();
        listener.ended();
      });

      stop = bridge.follow(session, block, {
        part: (part) => {
          if (fits(part)) listener.part(part);
        },
        ended: () => {
          release();
          listener.ended();
        },
      });

      return () => {
        release();
        stop();
      };
    },
    fit: bridge.fit,
    screen: async (session, block) => hosted(async () => screenOf(bridge, session, block)),
    write: async (session, block, data) => hosted(async () => bridge.write(session, block, data)),
    create: async () => hostResult(await hosted(async () => bridge.create())),
    act: async (session, action) =>
      hostResult(await hosted(async () => bridge.act(session, action))),
  };
};

const settling = <T>(read: Promise<T>, late: T) => {
  let timer: ReturnType<typeof setTimeout> | undefined;

  const deadline = new Promise<T>((resolve) => {
    timer = setTimeout(() => resolve(late), DEADLINE_MS);
  });

  return Promise.race([read, deadline]).finally(() => clearTimeout(timer));
};

export const createRexHosts = (reach: RexHostsReach) => {
  let listing: { at: number; hosts: Listed[] } | undefined;
  let reading: Promise<Listed[]> | undefined;

  const connections = createConnections(reach, (id, endpoint) =>
    sameHost(listing?.hosts.find((host) => host.id === id)?.endpoint, endpoint),
  );

  const read = async () => {
    const hosts = await reach.hosts().then(
      (entries) => entries.flatMap(listed).slice(0, MAX_HOSTS),
      (error: unknown) => {
        logger.warn("Rex's hosts couldn't be listed: {code}", { code: rexFailure(error).code });

        return listing?.hosts ?? [];
      },
    );

    listing = { at: Date.now(), hosts };
    connections.prune(hosts.flatMap(({ endpoint }) => (endpoint ? [endpoint] : [])));

    return hosts;
  };

  const list = async () => {
    if (listing && Date.now() - listing.at < LIST_MS) return listing.hosts;

    reading ??= read().finally(() => {
      reading = undefined;
    });

    return reading;
  };

  const connect = ({ id, name, endpoint }: Listed) => {
    if (!endpoint) throw new RexError('unreachable', unreadableAddress(name));

    return connections.connect({ id, name, endpoint });
  };

  const answer = async (host: Listed): Promise<RexHost> => {
    const { endpoint, ...shown } = host;

    if (!endpoint) return { ...shown, rex: null, problem: unreadableAddress(host.name) };

    const read = connect(host).then(
      async (connection) => ({
        rex: hostSessions(await connection.bridge.sessions()),
        problem: null,
      }),
      (error: unknown) => ({ rex: null, problem: rexFailure(error).message }),
    );

    return {
      ...shown,
      ...(await settling(read, { rex: null, problem: PROBLEMS.unreachable(host.name) })),
    };
  };

  return {
    list: async () => Promise.all((await list()).map(answer)),
    bridge: async (id: string) => {
      const host = (await list()).find((each) => each.id === id);

      return host && hostBridge(id, await connect(host), connections.hold);
    },
    close: connections.close,
  };
};

export type RexHosts = ReturnType<typeof createRexHosts>;
