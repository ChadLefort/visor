import { afterEach, expect, test } from 'bun:test';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { DEFAULT_LAUNCH_COLORS } from '@visor/shared/appearance/launch-colors';

import { readLaunchColors, writeLaunchColors } from './launch-colors';

const cleanup: string[] = [];

afterEach(async () => {
  for (const path of cleanup.splice(0)) await rm(path, { recursive: true, force: true });
});

const profile = async () => {
  const root = await mkdtemp(join(tmpdir(), 'visor-launch-'));

  cleanup.push(root);

  return root;
};

test('the window opens in One Dark until a theme is drawn, then in that theme', async () => {
  const root = await profile();

  expect(await readLaunchColors(root)).toEqual(DEFAULT_LAUNCH_COLORS);

  await writeLaunchColors(root, { background: '#f4f5f8', accent: '#7c3aed' });

  expect(await readLaunchColors(root)).toEqual({ background: '#f4f5f8', accent: '#7c3aed' });
});

test('a damaged file opens the window in One Dark', async () => {
  const root = await profile();

  await writeFile(join(root, 'desktop-launch.json'), '{"background":"white","accent":"#7c3aed"}');
  expect(await readLaunchColors(root)).toEqual(DEFAULT_LAUNCH_COLORS);

  await writeFile(join(root, 'desktop-launch.json'), 'not json');
  expect(await readLaunchColors(root)).toEqual(DEFAULT_LAUNCH_COLORS);
});
