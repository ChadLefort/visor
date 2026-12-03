import { DEFAULT_APPLICATIONS } from '@visor/shared/build/desktop-runtime';

import { applicationsDirectory, defaultDesktopApp, SYSTEM_PATH } from './identity';
import { verifyDesktopBundle } from './staged-bundle';

const systemOpen = async (app: string) => {
  const child = Bun.spawn(['/usr/bin/open', app], {
    env: { PATH: SYSTEM_PATH },
    stdin: 'ignore',
    stdout: 'inherit',
    stderr: 'inherit',
  });

  if ((await child.exited) !== 0) {
    throw new Error('macOS could not open Visor.');
  }
};

type OpenOptions = {
  applications?: string;
  opener?: (app: string) => Promise<void>;
};

export const openDesktop = async ({
  applications = DEFAULT_APPLICATIONS,
  opener = systemOpen,
}: OpenOptions = {}) => {
  const app = defaultDesktopApp(await applicationsDirectory(applications));

  await verifyDesktopBundle(app);
  await opener(app);

  return { app };
};

if (import.meta.main) {
  if (process.platform !== 'darwin') {
    throw new Error('Desktop opening requires macOS.');
  }

  if (process.argv.length !== 2) {
    throw new Error('desktop:open takes no arguments.');
  }

  console.log(JSON.stringify(await openDesktop()));
}
