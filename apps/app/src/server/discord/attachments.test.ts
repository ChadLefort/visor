import { afterEach, expect, it } from 'bun:test';
import { mkdir, mkdtemp, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { createConfinement } from '~/server/files/confinement';

import { attachable } from './attachments';

const directories: string[] = [];

afterEach(async () => {
  await Promise.all(
    directories.splice(0).map((path) => rm(path, { recursive: true, force: true })),
  );
});

it("never posts a file out of the chat's reach, even through a link named like an image", async () => {
  const home = await mkdtemp(join(tmpdir(), 'discord-files-'));
  const checkout = join(home, 'checkout');

  directories.push(home);
  await mkdir(checkout, { recursive: true });

  const secret = join(home, 'state.sqlite');
  const shared = join(checkout, 'chart.png');
  const link = join(checkout, 'innocent.png');

  await writeFile(secret, 'secret database');
  await writeFile(shared, 'a chart');
  await symlink(secret, link);

  const reach = createConfinement(join(home, 'memory'))({
    sandboxed: true,
    readOnly: [checkout],
  });

  const files = await attachable([secret, link, shared, join(checkout, 'missing.png')], reach);

  expect(files).toEqual([{ attachment: Buffer.from('a chart'), name: 'chart.png' }]);
});
