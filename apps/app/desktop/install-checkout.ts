import { rm } from 'node:fs/promises';
import { homedir } from 'node:os';

import { desktopPlatform } from '@visor/shared/build/desktop-runtime';

import { stageDesktop } from './build-artifact';
import { installDesktop } from './install';
import { installSigningIdentity, runCommand } from './local-signing';

if (desktopPlatform() !== 'macos-arm64') {
  throw new Error('Desktop installation currently supports macOS arm64 only.');
}

if (process.argv.length !== 2) throw new Error('desktop:install takes no arguments.');

let artifact: string | undefined;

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
} finally {
  if (artifact) await rm(artifact, { recursive: true, force: true });
}
