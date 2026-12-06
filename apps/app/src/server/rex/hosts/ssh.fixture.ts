import { rexFixture } from '~/server/rex/bridge.fixture';

type RexOptions = Omit<NonNullable<Parameters<typeof rexFixture>[0]>, 'socket'>;

import type { SshChild, SshSpawn } from './ssh';

type FakeHost = {
  probe?: string;
  refuse?: true;
  silent?: true;
  rex?: RexOptions;
};

const LINUX = 'Linux\n/home/chell\n/run/user/1000\n1000\n';

const text = (value: string) => new Blob([value]).stream();

const ended = (stdout: string, stderr: string, code: number): SshChild => ({
  stdout: text(stdout),
  stderr: text(stderr),
  exited: Promise.resolve(code),
  kill: () => {},
});

const after = (args: string[], flag: string) => args[args.indexOf(flag) + 1] ?? '';

export const fakeSsh = (hosts: Record<string, FakeHost>) => {
  const spawned: { args: string[]; env: Record<string, string> }[] = [];
  const running = new Map<string, () => void>();

  const tunnel = (host: FakeHost, local: string): SshChild => {
    const { promise: exited, resolve } = Promise.withResolvers<number>();
    const rex = host.silent ? undefined : rexFixture({ ...host.rex, socket: local });

    const kill = () => {
      running.delete(local);
      void rex?.then((fixture) => fixture[Symbol.asyncDispose]()).finally(() => resolve(143));

      if (!rex) resolve(143);
    };

    running.set(local, kill);

    return { pid: 40_000 + spawned.length, stdout: text(''), stderr: text(''), exited, kill };
  };

  const spawn: SshSpawn = (args, env) => {
    spawned.push({ args, env });

    const host = hosts[after(args, '--')];

    if (!host) return ended('', 'ssh: Could not resolve hostname\n', 255);

    if (host.refuse) return ended('', 'chell@host: Permission denied (publickey).\n', 255);

    if (args.includes('ClearAllForwardings=yes')) return ended(host.probe ?? LINUX, '', 0);

    return tunnel(host, after(args, '-L').split(':')[0] ?? '');
  };

  return {
    spawn,
    spawned,
    probes: () => spawned.filter(({ args }) => args.includes('ClearAllForwardings=yes')).length,
    tunnels: () => running.size,
    drop: () => {
      for (const kill of running.values()) kill();
    },
  };
};
