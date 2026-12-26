import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';

import { buildFolder } from './linux-build';
import type { LinuxBuild } from './linux-build';

export const PACKAGE = 'Visor-Terminal-0.2.0-linux-x64.tar.gz';

export const packBuild = async (directory: string, body = 'true') => {
  const visor = join(directory, 'visor', 'visor');
  const path = join(directory, PACKAGE);

  await mkdir(join(directory, 'visor'), { recursive: true });
  await writeFile(visor, `#!/bin/sh\n${body}\n`, { mode: 0o755 });

  const packed = Bun.spawnSync(['tar', '-czf', path, '-C', directory, 'visor']);

  if (!packed.success) throw new Error(packed.stderr.toString());

  const sha256 = new Bun.CryptoHasher('sha256').update(await Bun.file(path).bytes()).digest('hex');

  const build: LinuxBuild = { version: '0.2.0', sha256: { x64: sha256, arm64: 'f'.repeat(64) } };

  return { path, build, folder: buildFolder(build, 'x64') };
};
