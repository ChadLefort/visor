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

  expect(await readLaunchColors(root, 'dark')).toMatchObject({ background: '#1b1f24' });
  expect(await readLaunchColors(root, 'light')).toMatchObject({ background: '#eaeef2' });

  const latte = {
    background: '#f4f5f8',
    text: '#1f2328',
    dim: '#8c959f',
    accent: '#7c3aed',
    dots: false,
  };

  await writeLaunchColors(root, latte);

  expect(await readLaunchColors(root, 'dark')).toEqual(latte);
});

test('on Auto it opens in the scheme the system has now, not the one drawn last', async () => {
  const root = await profile();

  await writeLaunchColors(root, autoLaunchColors('light'));

  expect(await readLaunchColors(root, 'dark')).toEqual(autoLaunchColors('dark'));
});

test("a damaged file opens the window in the system's scheme", async () => {
  const root = await profile();

  await writeFile(
    join(root, 'desktop-launch.json'),
    '{"background":"white","text":"#1f2328","dim":"#8c959f","accent":"#7c3aed","dots":true}',
  );
  expect(await readLaunchColors(root, 'dark')).toEqual(autoLaunchColors('dark'));

  await writeFile(join(root, 'desktop-launch.json'), 'not json');
  expect(await readLaunchColors(root, 'dark')).toEqual(autoLaunchColors('dark'));
});
