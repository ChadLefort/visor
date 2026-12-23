import { existsSync } from 'node:fs';
import { basename, dirname, join } from 'node:path';

import { getRunningProcesses, killProcess } from '@visor/cli-shared/process/process';
import type { RunningProcess } from '@visor/cli-shared/process/process';
import { runCapture } from '@visor/cli-shared/process/shell';
import type { Result } from '@visor/cli-shared/result';

export type Port = RunningProcess & {
  command?: string;
  startedAt?: string;
  folder?: string;
  checkout?: string;
};

const PS_LINE = /^(\d+)\s+(?:(?:(\d+)-)?(\d+):)?(\d+):(\d+)\s+(.+)$/;

const readCommands = (stdout: string) =>
  new Map(
    stdout.split('\n').flatMap((line) => {
      const [, pid, days = 0, hours = 0, minutes, seconds, command] =
        PS_LINE.exec(line.trim()) ?? [];

      if (!pid) return [];

      const ran = ((Number(days) * 24 + Number(hours)) * 60 + Number(minutes)) * 60;
      const startedAt = new Date(Date.now() - (ran + Number(seconds)) * 1000).toISOString();

      return [[Number(pid), { command, startedAt }] as const];
    }),
  );

const readFolders = (stdout: string) =>
  new Map(
    stdout.split(/^p/m).flatMap((entry) => {
      const folder = /^n(\/.*)$/m.exec(entry)?.[1];

      return folder ? [[Number.parseInt(entry, 10), folder] as const] : [];
    }),
  );

const checkoutOf = (folder: string) => {
  for (let at = folder; at !== dirname(at); at = dirname(at)) {
    if (existsSync(join(at, '.git'))) return basename(at);
  }

  return basename(folder);
};

export const readPorts = async (matchers: string[], run = runCapture): Promise<Port[]> => {
  const processes = await getRunningProcesses(matchers, run);

  if (!processes.length) return [];

  const pids = processes.map(({ pid }) => pid).join(',');

  const [ps, lsof] = await Promise.all([
    run('ps', ['-p', pids, '-o', 'pid=,etime=,args=']),
    run('lsof', ['-a', '-p', pids, '-d', 'cwd', '-Fpn']),
  ]);

  const commands = readCommands(ps.stdout);
  const folders = readFolders(lsof.stdout);

  return processes
    .map((process) => {
      const folder = folders.get(process.pid);

      return {
        ...process,
        ...commands.get(process.pid),
        ...(folder && { folder, checkout: checkoutOf(folder) }),
      };
    })
    .toSorted((a, b) => a.port - b.port);
};

type Stopping = { run?: typeof runCapture; kill?: typeof killProcess };

// oxlint-disable-next-line visor/comments -- the system gives a finished process's id to a new one
/** Looks again first: the list may be old, and its process id may be another program's by now. */
export const freePort = async (
  matchers: string[],
  { port, pid }: Pick<Port, 'port' | 'pid'>,
  { run, kill = killProcess }: Stopping = {},
): Promise<Result> => {
  const holders = (await getRunningProcesses(matchers, run)).filter((held) => held.port === port);

  if (!holders.length) return { ok: true, data: undefined };

  if (!holders.some((held) => held.pid === pid)) {
    return { ok: false, error: `Another process uses port ${port} now, so nothing was stopped.` };
  }

  const stopped = await kill(pid);

  return stopped.ok ? { ok: true, data: undefined } : stopped;
};
