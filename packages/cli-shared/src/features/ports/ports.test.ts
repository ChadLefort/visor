import { afterEach, expect, test } from 'bun:test';
import { mkdir, mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { freePort, readPorts } from './ports';

const folders: string[] = [];

afterEach(async () => {
  for (const folder of folders.splice(0)) await rm(folder, { recursive: true, force: true });
});

const answer = (stdout: string) => ({ exitCode: 0, stdout, stderr: '' });

const LISTENING = `node 12 user 22u IPv4 0x1 0t0 TCP *:5173 (LISTEN)
bun 34 user 23u IPv4 0x2 0t0 TCP *:4310 (LISTEN)`;

const machine =
  ({ ps = '', cwd = '' }: { ps?: string; cwd?: string } = {}) =>
  async (command: string, args: string[]) => {
    if (command === 'ps') return answer(ps);

    return answer(args.includes('cwd') ? cwd : LISTENING);
  };

test('says what holds each port, since when, and the checkout around its folder', async () => {
  const root = await mkdtemp(join(tmpdir(), 'ports-'));
  const web = join(root, 'login-path/apps/web');
  const loose = join(root, 'loose');

  folders.push(root);
  await mkdir(join(root, 'login-path/.git'), { recursive: true });
  await mkdir(web, { recursive: true });

  const [api, vite] = await readPorts(
    ['node', 'bun'],
    machine({
      ps: '   12 04-03:00:00 node vite dev --port 5173\n   34 05:00 bun run api',
      cwd: `p12\nfcwd\nn${web}\np34\nfcwd\nn${loose}`,
    }),
  );

  expect(api).toMatchObject({ port: 4310, command: 'bun run api', checkout: 'loose' });
  expect(vite).toMatchObject({
    port: 5173,
    command: 'node vite dev --port 5173',
    folder: web,
    checkout: 'login-path',
  });

  const hours = (Date.parse(api?.startedAt ?? '') - Date.parse(vite?.startedAt ?? '')) / 3_600_000;

  expect(Math.round(hours)).toBe(99);
});

test('still lists a port when nothing more can be read about it', async () => {
  expect((await readPorts(['node'], machine())).map(({ port }) => port)).toEqual([5173]);
});

test('stops the process that holds the port, and says why it could not', async () => {
  const killed: number[] = [];

  const kill = async (pid: number) => {
    killed.push(pid);

    return { ok: false as const, error: 'It would not stop.' };
  };

  const freed = await freePort(['node'], { port: 5173, pid: 12 }, { run: machine(), kill });

  expect(freed).toEqual({ ok: false, error: 'It would not stop.' });
  expect(killed).toEqual([12]);
});

test('stops nothing when the port went free, or to another process', async () => {
  const kill = async () => {
    throw new Error('Nothing should be stopped.');
  };

  const free = (port: number) => freePort(['node'], { port, pid: 99 }, { run: machine(), kill });

  expect((await free(3000)).ok).toBe(true);

  expect(await free(5173)).toEqual({
    ok: false,
    error: 'Another process uses port 5173 now, so nothing was stopped.',
  });
});
