import { chmod } from 'node:fs/promises';
import { delimiter, join } from 'node:path';

export const putDevvmOnPath = async (directory: string) => {
  const devvm = join(directory, 'devvm');

  await Bun.write(devvm, '#!/bin/sh\nexit 1\n');
  await chmod(devvm, 0o755);
  process.env.PATH = [directory, process.env.PATH].join(delimiter);
};
