import { expect, test } from 'bun:test';
import { once } from 'node:events';
import { connect } from 'node:net';
import { join } from 'node:path';

import { eventually } from '@visor/testing/eventually.fixture';
import { temporaryDirectories } from '@visor/testing/temporary/temporary.fixture';

import { isOnlyVisor } from './single';

const temporary = temporaryDirectories('visor-one-');

test('a second Visor opens the first and leaves, and nothing else opens it', async () => {
  const directory = await temporary();
  const address = join(directory, 'visor.sock');
  let opened = 0;

  expect(await isOnlyVisor(address, () => (opened += 1))).toBe(true);

  const stranger = connect(address, () => stranger.write('quit'));

  stranger.resume();
  await once(stranger, 'close');
  expect(opened).toBe(0);

  expect(await isOnlyVisor(address, () => (opened += 10))).toBe(false);
  await eventually(() => opened === 1);
});
