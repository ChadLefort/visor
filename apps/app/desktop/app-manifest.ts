import { join } from 'node:path';

import { DESKTOP_RUNTIME } from '@visor/shared/build/desktop-runtime';

export const bundleAppManifest = async (app: string) => {
  await Bun.write(join(app, DESKTOP_RUNTIME.manifest), '{}\n');
};
