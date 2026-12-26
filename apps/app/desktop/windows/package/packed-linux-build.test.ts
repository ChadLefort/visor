import { afterEach, expect, test } from 'bun:test';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { packedLinuxBuild } from './packed-linux-build';

let directory: string;

afterEach(() => rm(directory, { recursive: true, force: true }));

test('records what each Linux build hashes to, and refuses to go without one', async () => {
  directory = await mkdtemp(join(tmpdir(), 'visor-packed-'));

  await writeFile(join(directory, 'Visor-Terminal-0.2.0-linux-x64.tar.gz'), 'x64');
  await expect(packedLinuxBuild(directory, '0.2.0')).rejects.toThrow('linux-arm64.tar.gz');

  await writeFile(join(directory, 'Visor-Terminal-0.2.0-linux-arm64.tar.gz'), 'arm64');

  expect(await packedLinuxBuild(directory, '0.2.0')).toEqual({
    version: '0.2.0',
    sha256: {
      x64: '5609f728403e197bb255ef50c62aeabb1f93b09f7b7c379903440b65cd4319cb',
      arm64: 'f69162950f235e3cdbbad33f1f912d1a504be90d8a37d002c735d6f3e3882265',
    },
  });
});
