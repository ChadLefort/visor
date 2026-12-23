import { rm } from 'node:fs/promises';
import { homedir } from 'node:os';
import { resolve } from 'node:path';

import { desktopPlatform } from '@visor/shared/build/desktop-runtime';

import { which } from '../src/server/processes/search-path';
import { stageDesktop } from './build-artifact';
import { installDesktop } from './install';
import { installSigningIdentity, runCommand } from './local-signing';

if (desktopPlatform() !== 'macos-arm64') {
  throw new Error('Desktop installation currently supports macOS arm64 only.');
}

if (process.argv.length !== 2) throw new Error('desktop:install takes no arguments.');

let artifact: string | undefined;

const packForVms = async () => {
  if (!which('devvm')) return;

  console.error('Packing Visor for VMs…');

  const child = Bun.spawn([process.execPath, 'desktop/vm-package/pack.ts'], {
    cwd: resolve(import.meta.dir, '..'),
    stdio: ['ignore', 'ignore', 'inherit'],
  });

  if ((await child.exited) !== 0) {
    console.error(
      'Visor is installed, but not its copy for VMs. Run bun run --cwd apps/app vm:package.',
    );
  }
};

try {
  console.log(
    JSON.stringify(
      await installDesktop({
        artifact: async () => {
          // Checked before the build, so a broken identity fails in seconds. VISOR_SIGN_IDENTITY
          // is the release's alone; a checkout install never reads it.
          const home = homedir();

          const identity = await installSigningIdentity(home, runCommand(home), (message) =>
            console.error(message),
          );

          console.error('Building Visor. This takes a couple of minutes…');
          artifact = (await stageDesktop(identity)).artifact;

          return artifact;
        },
        log: (message) => console.error(message),
      }),
    ),
  );
  await packForVms();
} finally {
  if (artifact) await rm(artifact, { recursive: true, force: true });
}
