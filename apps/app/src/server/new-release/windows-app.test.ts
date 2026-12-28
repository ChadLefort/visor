import { afterEach, expect, test } from 'bun:test';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { eventually } from '@visor/testing/eventually.fixture';

import { askWindowsApp, takeFailure } from './windows-app';

const roots: string[] = [];

afterEach(async () => {
  await Promise.all(roots.splice(0).map((root) => rm(root, { recursive: true, force: true })));
});

const builds = async () => {
  const folder = await mkdtemp(join(tmpdir(), 'visor-windows-app-'));

  roots.push(folder);

  return folder;
};

const neverSwaps = () => {
  throw new Error('The Windows app replaces this backend, not the backend itself.');
};

const update = (folder: string, report = (_step: string, _percent?: number) => {}) =>
  askWindowsApp(folder, 1)('0.2.0', { report, swap: neverSwaps });

test('it asks the Windows app that is open, and passes on why that failed', async () => {
  const folder = await builds();
  const pipe = join(folder, '.requests');

  await Bun.$`mkfifo ${pipe}`;
  await Bun.write(join(folder, '.update-failure'), 'an older failure');

  const app = Bun.spawn(['sh', '-c', 'read -r asked <> "$1" && echo "$asked"', 'sh', pipe]);
  const heard = new Response(app.stdout).text();
  const percents: (number | undefined)[] = [];
  let asked: Promise<void> | undefined;

  for (let tries = 0; tries < 500 && !asked; tries += 1) {
    const attempt = update(folder, (_step, percent) => percents.push(percent));
    const refused = await Promise.race([attempt.catch(() => true), heard.then(() => false)]);

    if (!refused) asked = attempt;
  }

  expect(await heard).toBe('update\n');

  for (const percent of [7, 43, 100]) {
    await Bun.write(join(folder, '.update-progress'), `${percent}\n`);
    await eventually(() => percents.at(-1) === percent);
  }

  await Bun.write(join(folder, '.update-failure'), 'GitHub didn’t answer.');
  await expect(asked).rejects.toThrow('GitHub didn’t answer.');
});

test('a failure is told once', async () => {
  const folder = await builds();

  await Bun.write(join(folder, '.update-failure'), 'Its installer stopped.');
  expect(takeFailure(folder)).toBe('Its installer stopped.');
  expect(takeFailure(folder)).toBeUndefined();
});

test('a Windows app that closes before it is done has not updated', async () => {
  const folder = await builds();
  const pipe = join(folder, '.requests');

  await Bun.$`mkfifo ${pipe}`;

  const app = Bun.spawn([
    'sh',
    '-c',
    'exec 3<>"$1"; echo ready; read -r asked <&3; rm "$1"',
    'sh',
    pipe,
  ]);

  await app.stdout.getReader().read();
  await expect(update(folder)).rejects.toThrow('Open Visor on that PC');
  expect(await app.exited).toBe(0);
});

test('with no Windows app to hear it, it says to open one', async () => {
  const folder = await builds();

  await expect(update(folder)).rejects.toThrow('Open Visor on that PC');

  await Bun.$`mkfifo ${join(folder, '.requests')}`;
  await expect(update(folder)).rejects.toThrow('Open Visor on that PC');
});
