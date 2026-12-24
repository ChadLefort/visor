import { readFile } from 'node:fs/promises';
import { basename } from 'node:path';

import { sha256 } from '@visor/app/desktop/runtime-integrity';

export const fileDigest = async (path: string) =>
  (await Bun.file(path).exists()) ? sha256(await readFile(path)) : undefined;

const LINE = /^([0-9a-f]{64}) {2}(.+)$/m;

/** The file's SHA-256 when the .sha256 beside it names the file and matches it. */
export const checkedDigest = async (path: string) => {
  const beside = Bun.file(`${path}.sha256`);

  if (!(await beside.exists())) return undefined;

  const [, digest, name] = LINE.exec(await beside.text()) ?? [];

  return name === basename(path) && (await fileDigest(path)) === digest ? digest : undefined;
};
