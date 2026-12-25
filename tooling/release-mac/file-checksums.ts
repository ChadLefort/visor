import { readFile } from 'node:fs/promises';
import { basename } from 'node:path';

import { sha256 } from '@visor/app/desktop/runtime-integrity';

import { listedChecksum } from '../release/listed-checksum';

export const fileDigest = async (path: string) =>
  (await Bun.file(path).exists()) ? sha256(await readFile(path)) : undefined;

export const checkedDigest = async (path: string) => {
  const beside = Bun.file(`${path}.sha256`);

  if (!(await beside.exists())) return undefined;

  const digest = listedChecksum(await beside.text(), basename(path));

  return digest && (await fileDigest(path)) === digest ? digest : undefined;
};
