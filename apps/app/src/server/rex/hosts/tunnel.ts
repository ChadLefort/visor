import { existsSync } from 'node:fs';

import type { RexEndpoint } from './endpoint';
import { parseProbe, remoteSocket } from './probe';
import { probeArguments, readCapped, refused, tunnelArguments } from './ssh';
import type { SshChild, SshSpawn } from './ssh';

export type HostReason = 'refused' | 'unreachable' | 'unreadable' | 'socket';

export class HostFailure extends Error {
  constructor(
    readonly reason: HostReason,
    readonly code: number | null,
  ) {
    super(`SSH failed: ${reason}`);
  }
}

const PROBE_OUTPUT_BYTES = 4096;
const STDERR_BYTES = 16 * 1024;

type Ssh = {
  spawn: SshSpawn;
  env: Record<string, string>;
  endpoint: RexEndpoint;
  ms: number;
  signal: AbortSignal;
};

const spawned = (ssh: Ssh, args: string[]) => {
  ssh.signal.throwIfAborted();

  const child = ssh.spawn(args, ssh.env);
  const kill = () => child.kill();

  ssh.signal.addEventListener('abort', kill, { once: true });
  void child.exited.finally(() => ssh.signal.removeEventListener('abort', kill));

  return child;
};

// oxlint-disable-next-line visor/comments
// A ProxyCommand helper can keep ssh's pipes open after ssh exits, so nothing waits on them past the deadline.
const deadline = (ms: number) => {
  const { promise, resolve } = Promise.withResolvers<'late'>();
  const timer = setTimeout(() => resolve('late'), ms);

  return { late: promise, clear: () => clearTimeout(timer) };
};

export const probeHost = async (ssh: Ssh) => {
  const child = spawned(ssh, probeArguments(ssh.endpoint));
  const { late, clear } = deadline(ssh.ms);

  try {
    const read = await Promise.race([
      Promise.all([
        readCapped(child.stdout, PROBE_OUTPUT_BYTES),
        readCapped(child.stderr, STDERR_BYTES),
        child.exited,
      ]),
      late,
    ]);

    if (read === 'late') {
      child.kill();

      throw new HostFailure('unreachable', null);
    }

    const [stdout, stderr, code] = read;

    if (code !== 0) throw new HostFailure(refused(stderr) ? 'refused' : 'unreachable', code);

    const platform = parseProbe(stdout);

    if (!platform) throw new HostFailure('unreadable', code);

    return remoteSocket(platform);
  } finally {
    clear();
  }
};

export type Tunnel = {
  socket: string;
  closed: Promise<unknown>;
  close: () => void;
};

// oxlint-disable-next-line visor/comments
// fs.watch on macOS can miss a file made right after the watch starts.
const appearing = (socket: string) => {
  const { promise, resolve } = Promise.withResolvers<'ready'>();
  const check = () => existsSync(socket) && resolve('ready');
  const poll = setInterval(check, 100);

  return { ready: promise, check, stop: () => clearInterval(poll) };
};

const forwarding = async (
  child: SshChild,
  socket: ReturnType<typeof appearing>,
  late: Promise<'late'>,
  local: string,
): Promise<Tunnel> => {
  const stderr = readCapped(child.stderr, STDERR_BYTES);

  void readCapped(child.stdout, 0);
  socket.check();

  const first = await Promise.race([
    socket.ready,
    child.exited.then(() => 'exited' as const),
    late,
  ]);

  if (first === 'ready') return { socket: local, closed: child.exited, close: () => child.kill() };

  child.kill();

  const code = first === 'exited' ? await child.exited : null;
  const said = code === null ? '' : await Promise.race([stderr, late.then(() => '')]);

  throw new HostFailure(refused(said) ? 'refused' : 'unreachable', code);
};

export const openTunnel = async (
  ssh: Ssh,
  local: string,
  remote: string,
  started: (pid: number) => void,
): Promise<Tunnel> => {
  const socket = appearing(local);
  const { late, clear } = deadline(ssh.ms);

  try {
    const child = spawned(ssh, tunnelArguments(ssh.endpoint, local, remote));

    if (child.pid !== undefined) started(child.pid);

    return await forwarding(child, socket, late, local);
  } finally {
    socket.stop();
    clear();
  }
};
