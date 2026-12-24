import { chmod } from 'node:fs/promises';
import { delimiter, join } from 'node:path';

/** Puts a `devvm` first on PATH, for a test whose stand-in `visor` answers about VMs. */
export const putDevvmOnPath = async (directory: string) => {
  const devvm = join(directory, 'devvm');

  await Bun.write(devvm, '#!/bin/sh\nexit 1\n');
  await chmod(devvm, 0o755);
  process.env.PATH = [directory, process.env.PATH].join(delimiter);
};
