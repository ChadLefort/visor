import { expect, test } from 'bun:test';
import { once } from 'node:events';
import { mkdtemp, rm } from 'node:fs/promises';
import { connect } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { eventually } from '@visor/testing/eventually.fixture';

import { isOnlyVisor } from './single';

test('a second Visor opens the first and leaves, and nothing else opens it', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'visor-one-'));
  const address = join(directory, 'visor.sock');
  let opened = 0;

  try {
    expect(await isOnlyVisor(address, () => (opened += 1))).toBe(true);

    const stranger = connect(address, () => stranger.write('quit'));

    stranger.resume();
    await once(stranger, 'close');
    expect(opened).toBe(0);

    expect(await isOnlyVisor(address, () => (opened += 10))).toBe(false);
    await eventually(() => opened === 1);
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});
