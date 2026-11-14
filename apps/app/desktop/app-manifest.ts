import { join } from 'node:path';

import { type AppManifest, AppManifestSchema } from '@visor/shared/app-manifest';
import { DESKTOP_RUNTIME } from '@visor/shared/desktop-runtime';

// Staging already built the app's visor, so only the manifest is left to write.
export const bundleAppManifest = async (app: string, manifest: AppManifest) => {
  await Bun.write(
    join(app, DESKTOP_RUNTIME.manifest),
    `${JSON.stringify(AppManifestSchema.parse(manifest), null, 2)}\n`,
  );
};
