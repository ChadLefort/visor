import { afterEach, expect, test } from 'bun:test';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { readLaunchColors, writeLaunchColors } from './launch-colors';
import { autoLaunchColors } from './launch-colors-schema';

const cleanup: string[] = [];

afterEach(async () => {
  for (const path of cleanup.splice(0)) await rm(path, { recursive: true, force: true });
});

const profile = async () => {
  const root = await mkdtemp(join(tmpdir(), 'visor-launch-'));

  cleanup.push(root);

  return root;
};

test("the window opens in the system's scheme until a theme is drawn, then in that theme", async () => {
  const root = await profile();

  expect(await readLaunchColors(root, 'dark')).toMatchObject({ background: '#282c34' });
  expect(await readLaunchColors(root, 'light')).toMatchObject({ background: '#ffffff' });

  await writeLaunchColors(root, { background: '#f4f5f8', accent: '#7c3aed' });

  expect(await readLaunchColors(root, 'dark')).toEqual({
    background: '#f4f5f8',
    accent: '#7c3aed',
  });
});

test('on Auto it opens in the scheme the system has now, not the one drawn last', async () => {
  const root = await profile();

  await writeLaunchColors(root, autoLaunchColors('light'));

  expect(await readLaunchColors(root, 'dark')).toEqual(autoLaunchColors('dark'));
});

test("a damaged file opens the window in the system's scheme", async () => {
  const root = await profile();

  await writeFile(join(root, 'desktop-launch.json'), '{"background":"white","accent":"#7c3aed"}');
  expect(await readLaunchColors(root, 'dark')).toEqual(autoLaunchColors('dark'));

  await writeFile(join(root, 'desktop-launch.json'), 'not json');
  expect(await readLaunchColors(root, 'dark')).toEqual(autoLaunchColors('dark'));
});
