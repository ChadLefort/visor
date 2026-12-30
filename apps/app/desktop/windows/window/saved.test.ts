import { expect, test } from 'bun:test';
import { join } from 'node:path';

import { temporaryDirectories } from '@visor/testing/temporary/temporary.fixture';

import { savedChoice } from './saved';

const temporary = temporaryDirectories('visor-saved-');

test('keeps the choice, and starts afresh from what it cannot read', async () => {
  const root = await temporary();
  const file = Bun.file(join(root, 'desktop-windows.json'));
  const saved = savedChoice(root);

  expect(await saved.read()).toEqual({});

  await saved.write({ connect: { kind: 'distro', name: 'Ubuntu' }, wslInstalledAt: 5 });
  expect(await saved.read()).toEqual({
    connect: { kind: 'distro', name: 'Ubuntu' },
    wslInstalledAt: 5,
  });

  await file.write('{"connect":{"kind":"visor","url":"file:///c:/"},"wslInstalledAt":5}');
  expect(await saved.read()).toEqual({ connect: undefined, wslInstalledAt: 5 });

  await file.write('half a fi');
  expect(await saved.read()).toEqual({});
});
