import { join } from 'node:path';

import { sha256 } from '@visor/app/desktop/runtime-integrity';
import { terminalPackageName } from '@visor/shared/build/terminal-package.node';

import { LinuxBuildSchema } from '../wsl/linux-build';
import type { LinuxArch } from '../wsl/linux-build';

const digest = async (directory: string, version: string, arch: LinuxArch) => {
  const name = terminalPackageName(version, `linux-${arch}`);
  const file = Bun.file(join(directory, name));

  if (!(await file.exists())) {
    throw new Error(`${name} isn't in ${directory}. The Windows app installs it in WSL.`);
  }

  return sha256(await file.bytes());
};

export const packedLinuxBuild = async (directory: string, version: string) =>
  LinuxBuildSchema.parse({
    version,
    sha256: {
      x64: await digest(directory, version, 'x64'),
      arm64: await digest(directory, version, 'arm64'),
    },
  });
