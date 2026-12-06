import { afterEach, expect, test } from 'bun:test';
import { chmod, mkdtemp, readdir, realpath, rm, stat, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { rexHostsDirectory } from './directory';
import type { TunnelProcesses } from './directory';

const roots: string[] = [];

afterEach(async () => {
  await Promise.all(roots.splice(0).map((root) => rm(root, { recursive: true, force: true })));
});

const profile = async () => {
  const root = await realpath(await mkdtemp(join(tmpdir(), 'rex-hosts-profile-')));

  roots.push(root);

  return { root, database: join(root, 'state.sqlite') };
};

const processes = (commands: Record<number, string>) => {
  const killed: number[] = [];
  const asked: number[][] = [];

  const running: TunnelProcesses = {
    commandsOf: async (pids) => {
      asked.push(pids);

      return new Map(Object.entries(commands).map(([pid, command]) => [Number(pid), command]));
    },
    kill: (pid) => {
      if (pid === 104) throw new Error('ESRCH');

      killed.push(pid);
    },
  };

  return { running, killed, asked };
};

test("makes a private directory in the profile's runtime, emptied of the last run's sockets once", async () => {
  const { root, database } = await profile();
  const directory = rexHostsDirectory(database, processes({}).running);
  const made = await directory.path();

  expect(made).toBe(join(root, 'runtime', 'rex-hosts'));
  expect((await stat(made)).mode & 0o777).toBe(0o700);

  await writeFile(join(made, '1.sock'), '');

  const again = rexHostsDirectory(database, processes({}).running);

  await again.path();
  expect(await readdir(made)).toEqual([]);

  await writeFile(join(made, '2.sock'), '');
  await again.path();
  expect(await readdir(made)).toEqual(['2.sock']);
});

test("stops the last run's tunnels, and no process that has since taken a pid", async () => {
  const { root, database } = await profile();
  const made = join(root, 'runtime', 'rex-hosts');
  const last = rexHostsDirectory(database, processes({}).running);

  await last.path();
  await Promise.all([101, 102, 101, 103, 104].map(last.record));

  const { running, killed, asked } = processes({
    101: `/usr/bin/ssh -o BatchMode=yes -N -T -L ${made}/1.sock:/run/user/1000/rex/server.sock -- chell@atlas`,
    102: '/usr/bin/vim notes.txt',
    103: `/usr/bin/ssh -L ${made}-elsewhere/1.sock:/x -- chell@atlas`,
    104: `/usr/bin/ssh -L ${made}/2.sock:/x -- chell@atlas`,
    105: `/usr/bin/ssh -L ${made}/3.sock:/x -- chell@atlas`,
  });

  await rexHostsDirectory(database, running).path();

  expect(asked.map((pids) => pids.toSorted((first, second) => first - second))).toEqual([
    [101, 102, 103, 104],
  ]);
  expect(killed).toEqual([101]);
  expect(await readdir(made)).toEqual([]);
});

test('refuses a directory others can read', async () => {
  const { root, database } = await profile();
  const directory = rexHostsDirectory(database, processes({}).running);

  await directory.path();
  await chmod(join(root, 'runtime', 'rex-hosts'), 0o750);

  await expect(directory.path()).rejects.toThrow();
});
