import { appendFile, mkdir, readdir, readFile, rm } from 'node:fs/promises';
import { dirname, join } from 'node:path';

import { getLogger } from '@logtape/logtape';

import { privateStat } from '~/server/files/private-files';
import { controlPaths } from '~/server/local-backend/control-files';

const logger = getLogger(['visor', 'rex', 'hosts']);

const TUNNELS = 'tunnels';

const exists = (error: unknown) =>
  error instanceof Error && 'code' in error && error.code === 'EEXIST';

export type TunnelProcesses = {
  commandsOf: (pids: number[]) => Promise<Map<number, string>>;
  kill: (pid: number) => void;
};

const systemProcesses: TunnelProcesses = {
  commandsOf: async (pids) => {
    const ps = Bun.spawn(['/bin/ps', '-ww', '-o', 'pid=,command=', '-p', pids.join(',')], {
      stdin: 'ignore',
      stdout: 'pipe',
      stderr: 'ignore',
    });

    const listed = await new Response(ps.stdout).text();

    return new Map(
      listed.split('\n').flatMap((line) => {
        const [, pid, command] = /^\s*(\d+)\s+(.*)$/.exec(line) ?? [];

        return pid && command ? [[Number(pid), command] as const] : [];
      }),
    );
  },
  kill: (pid) => process.kill(pid, 'SIGTERM'),
};

export type RexHostsDirectory = {
  path: () => Promise<string>;
  record: (pid: number) => Promise<void>;
};

// oxlint-disable-next-line visor/comments
// A backend that died without closing leaves its ssh -N tunnels running. A recorded pid may since
// belong to another process, so only an ssh naming this directory is stopped.
const reap = async (directory: string, processes: TunnelProcesses) => {
  const recorded = await readFile(join(directory, TUNNELS), 'utf8').catch(() => '');

  const pids = [
    ...new Set(recorded.split('\n').flatMap((line) => (/^\d+$/.test(line) ? [Number(line)] : []))),
  ];

  if (!pids.length) return;

  const commands = await processes.commandsOf(pids).catch(() => new Map<number, string>());

  for (const [pid, command] of commands) {
    if (
      pids.includes(pid) &&
      command.startsWith('/usr/bin/ssh ') &&
      command.includes(`${directory}/`)
    ) {
      try {
        processes.kill(pid);
      } catch {
        logger.warn('A Rex host tunnel from the last run exited before Visor could stop it.');
      }
    }
  }
};

export const rexHostsDirectory = (
  database: string,
  processes: TunnelProcesses = systemProcesses,
): RexHostsDirectory => {
  let cleared: Promise<void> | undefined;

  const path = async () => {
    const paths = await controlPaths(dirname(database), database, true);

    if (!paths) throw new Error("Visor's runtime directory is missing.");

    const directory = join(paths.runtime, 'rex-hosts');

    await mkdir(directory, { mode: 0o700 }).catch((error: unknown) => {
      if (!exists(error)) throw error;
    });
    await privateStat(directory, 'directory', paths.uid);
    paths.assertCurrent();

    cleared ??= reap(directory, processes)
      .then(async () => readdir(directory))
      .then(async (names) => {
        await Promise.all(names.map((name) => rm(join(directory, name), { force: true })));
      });
    await cleared;

    return directory;
  };

  return {
    path,
    record: async (pid) => appendFile(join(await path(), TUNNELS), `${pid}\n`, { mode: 0o600 }),
  };
};
