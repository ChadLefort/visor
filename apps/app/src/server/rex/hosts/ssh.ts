import type { RexEndpoint } from './endpoint';
import { destination } from './endpoint';
import { PROBE_COMMAND } from './probe';

export type SshChild = {
  pid?: number;
  stdout: ReadableStream<Uint8Array>;
  stderr: ReadableStream<Uint8Array>;
  exited: Promise<number>;
  kill: () => void;
};

export type SshSpawn = (args: string[], env: Record<string, string>) => SshChild;

// oxlint-disable-next-line visor/comments
// The system's own ssh, never one a PATH entry puts first.
const SSH = '/usr/bin/ssh';

export const spawnSsh: SshSpawn = (args, env) =>
  Bun.spawn([SSH, ...args], { env, stdin: 'ignore', stdout: 'pipe', stderr: 'pipe' });

// oxlint-disable-next-line visor/comments
// Host keys follow the owner's known_hosts, never a new one accepted, and nothing the owner's
// config adds may run a command, forward a login or leave ssh running where Visor can't stop it.
// Older OpenSSH doesn't know ForkAfterAuthentication, so it's told to skip it rather than fail.
const PINNED = [
  'BatchMode=yes',
  'ConnectTimeout=8',
  'ServerAliveInterval=15',
  'ServerAliveCountMax=3',
  'ControlMaster=no',
  'ControlPath=none',
  'ForwardAgent=no',
  'ForwardX11=no',
  'StrictHostKeyChecking=yes',
  'UpdateHostKeys=no',
  'PermitLocalCommand=no',
  'IgnoreUnknown=ForkAfterAuthentication',
  'ForkAfterAuthentication=no',
].flatMap((option) => ['-o', option]);

const target = (endpoint: RexEndpoint) => [
  ...(endpoint.port === undefined ? [] : ['-p', String(endpoint.port)]),
  '--',
  destination(endpoint),
];

// oxlint-disable-next-line visor/comments
// ClearAllForwardings drops the owner's config's forwards, and would drop -L too.
export const probeArguments = (endpoint: RexEndpoint) => [
  ...PINNED,
  '-o',
  'ClearAllForwardings=yes',
  '-T',
  ...target(endpoint),
  PROBE_COMMAND,
];

export const tunnelArguments = (endpoint: RexEndpoint, local: string, remote: string) => [
  ...PINNED,
  '-o',
  'ExitOnForwardFailure=yes',
  '-o',
  'StreamLocalBindUnlink=yes',
  '-o',
  'StreamLocalBindMask=0177',
  '-N',
  '-T',
  '-L',
  `${local}:${remote}`,
  ...target(endpoint),
];

const PASSED = ['HOME', 'USER', 'LOGNAME'];

export const sshEnvironment = (
  env: Record<string, string | undefined>,
): Record<string, string> => ({
  ...Object.fromEntries(
    PASSED.flatMap((name) => {
      const value = env[name];

      return value ? [[name, value]] : [];
    }),
  ),
  PATH: '/usr/bin:/bin:/usr/sbin:/sbin',
});

// oxlint-disable-next-line visor/comments
/** The start of a stream, read to its end so the writer never blocks on a full pipe. */
export const readCapped = async (stream: ReadableStream<Uint8Array>, max: number) => {
  const kept: Uint8Array[] = [];
  let length = 0;

  for await (const chunk of stream) {
    if (length < max) kept.push(chunk.subarray(0, max - length));

    length += chunk.length;
  }

  return new TextDecoder().decode(Buffer.concat(kept));
};

// oxlint-disable-next-line visor/comments
// What ssh says when the host turned the owner's key away or its host key doesn't match. Read only
// to choose how long to wait before trying again; it may name the host, so it's never logged.
const REFUSED =
  /Permission denied|Host key verification failed|REMOTE HOST IDENTIFICATION HAS CHANGED|No more authentication methods|Too many authentication failures/i;

export const refused = (stderr: string) => REFUSED.test(stderr);
