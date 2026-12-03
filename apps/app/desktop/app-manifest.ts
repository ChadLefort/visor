import { join } from 'node:path';

import { AppManifestSchema } from '@visor/shared/build/app-manifest';
import type { AppManifest } from '@visor/shared/build/app-manifest';
import { DESKTOP_RUNTIME } from '@visor/shared/build/desktop-runtime';

export const bundleAppManifest = async (app: string, manifest: AppManifest) => {
  await Bun.write(
    join(app, DESKTOP_RUNTIME.manifest),
    `${JSON.stringify(AppManifestSchema.parse(manifest), null, 2)}\n`,
  );
};
