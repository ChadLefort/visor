import { afterEach, beforeEach, expect, it } from 'bun:test';
import { mkdir, mkdtemp, rename, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { eventually } from '@visor/testing/eventually.fixture';

import { createVmWatch } from './watch-vms';

const { XDG_DATA_HOME } = process.env;

let root: string;

beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), 'visor-watch-vms-'));
  process.env.XDG_DATA_HOME = root;
});

afterEach(async () => {
  if (XDG_DATA_HOME === undefined) delete process.env.XDG_DATA_HOME;
  else process.env.XDG_DATA_HOME = XDG_DATA_HOME;

  await rm(root, { recursive: true, force: true });
});

it('notices devvm replacing its SSH config, also when devvm came after Visor started', async () => {
  let noticed = 0;
  const watching = createVmWatch(() => noticed++);

  watching.start();
  watching.start();
  expect(noticed).toBe(0);
  await mkdir(join(root, 'devvm'));
  watching.start();
  watching.start();
  expect(noticed).toBe(1);

  await eventually(async () => {
    await writeFile(join(root, 'devvm', 'next'), 'Host devvm-shop');
    await rename(join(root, 'devvm', 'next'), join(root, 'devvm', 'ssh_config'));

    return noticed > 1;
  });

  watching.close();
});
