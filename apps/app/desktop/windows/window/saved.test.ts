import { expect, test } from 'bun:test';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { savedChoice } from './saved';

test('keeps the choice, and starts afresh from what it cannot read', async () => {
  const root = await mkdtemp(join(tmpdir(), 'visor-saved-'));
  const file = Bun.file(join(root, 'desktop-windows.json'));
  const saved = savedChoice(root);

  try {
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
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});
