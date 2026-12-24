import { afterEach, expect, test } from 'bun:test';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { ROOT } from '../repo';
import { EARLY_MALLOC_ZONE } from './cef-pin';

const roots: string[] = [];

afterEach(async () => {
  for (const root of roots.splice(0)) await rm(root, { recursive: true, force: true });
});

test.skipIf(process.platform !== 'darwin')(
  'Chromium can replace the default malloc zone while other threads allocate',
  async () => {
    const root = await mkdtemp(join(tmpdir(), 'visor-malloc-zone-'));
    const program = join(root, 'replace');

    roots.push(root);

    const compiled = Bun.spawnSync([
      'clang',
      '-O1',
      join(ROOT, 'apps/macos/VisorMac/Browser/CEF/early-malloc-zone.c'),
      join(import.meta.dir, 'cef/early-malloc-zone.fixture.c'),
      '-o',
      program,
    ]);

    expect(compiled.stderr.toString()).not.toContain('error:');

    const ran = Bun.spawnSync([program, EARLY_MALLOC_ZONE]);

    expect({ exitCode: ran.exitCode, signal: ran.signalCode }).toEqual({
      exitCode: 0,
      signal: undefined,
    });
  },
);
