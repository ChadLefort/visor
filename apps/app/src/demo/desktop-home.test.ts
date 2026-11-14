import { afterEach, expect, test } from 'bun:test';
import { mkdtemp, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { DEMO_MARKER, demoHome } from './desktop-home';

const homes: string[] = [];

afterEach(async () => {
  for (const home of homes.splice(0)) await rm(home, { recursive: true, force: true });
});

const home = async () => {
  const path = await mkdtemp(join(tmpdir(), 'visor-demo-home-'));

  homes.push(path);

  return path;
};

test('the desktop app follows HOME only into a home the demo marked', async () => {
  const plain = await home();
  const marked = await home();
  const linked = await home();

  await writeFile(join(marked, DEMO_MARKER), '');
  await symlink(join(marked, DEMO_MARKER), join(linked, DEMO_MARKER));

  expect(await demoHome(plain)).toBeUndefined();
  expect(await demoHome(linked)).toBeUndefined();
  expect(await demoHome(undefined)).toBeUndefined();
  expect(await demoHome(marked)).toBe(marked);
});
