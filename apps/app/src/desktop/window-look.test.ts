import { afterEach, expect, test } from 'bun:test';
import { mkdtemp, readdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { readWindowLook, writeWindowLook } from './window-look';

const cleanup: string[] = [];

afterEach(async () => {
  for (const path of cleanup.splice(0)) await rm(path, { recursive: true, force: true });
});

const profile = async () => {
  const root = await mkdtemp(join(tmpdir(), 'visor-look-'));

  cleanup.push(root);

  return root;
};

test('the window opens opaque until a look is saved, then keeps it', async () => {
  const root = await profile();

  expect(await readWindowLook(root)).toEqual({ opacity: 1, blur: 0 });

  await writeWindowLook(root, { opacity: 0.85, blur: 20 });

  expect(await readWindowLook(root)).toEqual({ opacity: 0.85, blur: 20 });
  expect(await readdir(root)).toEqual(['desktop-window.json']);
});

test('a damaged or out-of-range file opens the window opaque', async () => {
  const root = await profile();

  await writeFile(join(root, 'desktop-window.json'), '{"opacity":1.5,"blur":20}');
  expect(await readWindowLook(root)).toEqual({ opacity: 1, blur: 0 });

  await writeFile(join(root, 'desktop-window.json'), 'not json');
  expect(await readWindowLook(root)).toEqual({ opacity: 1, blur: 0 });
});
