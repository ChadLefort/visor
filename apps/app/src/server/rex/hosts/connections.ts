import { join } from 'node:path';

import { getLogger } from '@logtape/logtape';

import { createRexBridge } from '~/server/rex/bridge';
import type { RexBridge, RexHostEntry } from '~/server/rex/bridge';
import { RexError } from '~/server/rex/control';

import type { RexHostsDirectory } from './directory';
import { endpointKey, sameEndpoint } from './endpoint';
import type { RexEndpoint } from './endpoint';
import { sshEnvironment } from './ssh';
import type { SshSpawn } from './ssh';
import { HostFailure, openTunnel, probeHost } from './tunnel';
import type { HostReason, Tunnel } from './tunnel';

const logger = getLogger(['visor', 'rex', 'hosts']);

const IDLE_MS = 5 * 60_000;
const RETRY_MS = 60_000;
const REFUSED_RETRY_MS = 15 * 60_000;
const DEADLINE_MS = 12_000;

// oxlint-disable-next-line visor/comments
// sun_path holds 104 bytes with its terminator, and ssh expands % and ${} in a forwarded path.
const MAX_SOCKET_BYTES = 103;
const SOCKET_PATH = /^\/[A-Za-z0-9._/-]*$/;

export type RexHostsReach = {
  hosts: () => Promise<RexHostEntry[]>;
  spawn: SshSpawn;
  env: Record<string, string | undefined>;
  directory: RexHostsDirectory;
};

export type Connection = {
  endpoint: RexEndpoint;
  tunnel: Tunnel;
  bridge: RexBridge;
  streams: number;
  enders: Set<() => void>;
  idle?: ReturnType<typeof setTimeout>;
};

type Host = { id: string; name: string; endpoint: RexEndpoint };

export const PROBLEMS: Record<HostReason, (name: string) => string> = {
  refused: (name) => `Visor couldn't sign in to ${name} over SSH.`,
  unreachable: (name) => `${name} didn't answer.`,
  unreadable: (name) => `Visor couldn't find ${name}'s Rex.`,
  socket: (name) => `Visor's profile path is too long to reach ${name}.`,
};

const reasonOf = (error: unknown) => (error instanceof HostFailure ? error.reason : 'unreachable');

const sshFor = (reach: RexHostsReach, endpoint: RexEndpoint, signal: AbortSignal) => ({
  spawn: reach.spawn,
  env: sshEnvironment(reach.env),
  endpoint,
  ms: DEADLINE_MS,
  signal,
});

const socketIn = async (reach: RexHostsReach, name: string) => {
  const local = join(await reach.directory.path(), name);

  if (Buffer.byteLength(local) > MAX_SOCKET_BYTES || !SOCKET_PATH.test(local)) {
    throw new HostFailure('socket', null);
  }

  return local;
};

const tunnelTo = async (
  reach: RexHostsReach,
  probes: Map<string, string>,
  name: string,
  endpoint: RexEndpoint,
  signal: AbortSignal,
) => {
  const ssh = sshFor(reach, endpoint, signal);
  const key = endpointKey(endpoint);
  const remote = probes.get(key) ?? (await probeHost(ssh));

  probes.set(key, remote);

  const local = await socketIn(reach, name);

  const tunnel = await openTunnel(ssh, local, remote, (pid) => {
    reach.directory.record(pid).catch(() => {
      logger.warn("Visor couldn't record a Rex host tunnel's process.");
    });
  });

  return {
    endpoint,
    tunnel,
    bridge: createRexBridge(local),
    streams: 0,
    enders: new Set(),
  } satisfies Connection;
};

type Listed = (id: string, endpoint: RexEndpoint) => boolean;

const holding =
  (rest: (id: string, connection: Connection) => void) =>
  (id: string, connection: Connection, dropped: () => void) => {
    let held = true;

    connection.streams += 1;
    connection.enders.add(dropped);
    clearTimeout(connection.idle);

    return () => {
      if (!held) return;

      held = false;
      connection.streams -= 1;
      connection.enders.delete(dropped);
      rest(id, connection);
    };
  };

const createBackoff = () => {
  const failures = new Map<string, { until: number; problem: string; endpoint: RexEndpoint }>();

  return {
    failed: (host: Host, error: unknown): never => {
      const reason = reasonOf(error);
      const problem = PROBLEMS[reason](host.name);

      logger.warn('Visor could not reach the Rex host {host}: {reason}, exit {code}', {
        host: host.name,
        reason,
        code: error instanceof HostFailure ? error.code : null,
      });
      failures.set(host.id, {
        until: Date.now() + (reason === 'refused' ? REFUSED_RETRY_MS : RETRY_MS),
        problem,
        endpoint: host.endpoint,
      });

      throw new RexError('unreachable', problem);
    },
    blocked: (id: string) => {
      const failure = failures.get(id);

      return failure && Date.now() < failure.until ? failure.problem : undefined;
    },
    prune: (listed: Listed) => {
      for (const [id, { endpoint }] of failures) if (!listed(id, endpoint)) failures.delete(id);
    },
  };
};

export const createConnections = (reach: RexHostsReach, listed: Listed) => {
  const connections = new Map<string, Connection>();
  const opening = new Map<string, Promise<Connection>>();
  const backoff = createBackoff();
  const probes = new Map<string, string>();
  const closing = new AbortController();
  let counter = 0;

  const drop = (id: string) => {
    const connection = connections.get(id);

    if (!connection) return;

    connections.delete(id);
    clearTimeout(connection.idle);

    for (const dropped of connection.enders) dropped();

    connection.tunnel.close();
    void connection.bridge.close();
  };

  const current = (id: string, connection: Connection) => connections.get(id) === connection;

  const rest = (id: string, connection: Connection) => {
    clearTimeout(connection.idle);

    if (connection.streams > 0 || !current(id, connection)) return;

    connection.idle = setTimeout(() => {
      if (current(id, connection)) drop(id);
    }, IDLE_MS);
  };

  const establish = async ({ id, endpoint }: Host): Promise<Connection> => {
    const connection: Connection = await tunnelTo(
      reach,
      probes,
      `${++counter}.sock`,
      endpoint,
      closing.signal,
    );

    void connection.tunnel.closed.then(() => {
      if (current(id, connection)) drop(id);
    });

    return connection;
  };

  const opened = (host: Host, connection: Connection) => {
    if (closing.signal.aborted || !listed(host.id, host.endpoint)) {
      connection.tunnel.close();

      throw new RexError('unreachable', PROBLEMS.unreachable(host.name));
    }

    connections.set(host.id, connection);
    rest(host.id, connection);

    return connection;
  };

  const start = (host: Host) => {
    const attempt = establish(host)
      .then(
        (connection) => opened(host, connection),
        (error: unknown) => backoff.failed(host, error),
      )
      .finally(() => opening.delete(host.id));

    opening.set(host.id, attempt);

    return attempt;
  };

  return {
    connect: async (host: Host) => {
      const open = connections.get(host.id);

      if (open) {
        rest(host.id, open);

        return open;
      }

      const problem = backoff.blocked(host.id);

      if (problem) throw new RexError('unreachable', problem);

      return opening.get(host.id) ?? start(host);
    },
    hold: holding(rest),
    prune: (endpoints: RexEndpoint[]) => {
      for (const [id, { endpoint }] of connections) if (!listed(id, endpoint)) drop(id);

      backoff.prune(listed);

      const keys = new Set(endpoints.map(endpointKey));

      for (const key of probes.keys()) if (!keys.has(key)) probes.delete(key);
    },
    close: () => {
      closing.abort();

      for (const id of connections.keys()) drop(id);
    },
  };
};

export const sameHost = (endpoint: RexEndpoint | undefined, other: RexEndpoint) =>
  Boolean(endpoint && sameEndpoint(endpoint, other));
