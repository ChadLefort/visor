import { afterEach, expect, test } from 'bun:test';
import { mkdir, mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { unpackedDownload } from './terminal-package.node';

const roots: string[] = [];

afterEach(async () => {
  for (const root of roots.splice(0)) await rm(root, { recursive: true, force: true });
});

test('tells the unpacked download from a checkout by the build it records', async () => {
  const root = await mkdtemp(join(tmpdir(), 'visor-unpacked-'));
  const from = join(root, 'packages/cli-shared/src/cli');

  roots.push(root);
  await mkdir(from, { recursive: true });
  await Bun.write(join(root, 'apps/cli/package.json'), '{}');
  expect(unpackedDownload(from)).toBeUndefined();

  await Bun.write(join(root, 'apps/app/build.json'), '{}');
  expect(unpackedDownload(from)).toBe(root);
});
