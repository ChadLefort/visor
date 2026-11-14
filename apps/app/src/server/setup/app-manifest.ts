import { readFileSync } from 'node:fs';

import { type AppManifest, parseAppManifest } from '@visor/shared/app-manifest';

import { runningBundle } from '@/server/runtime/app-bundle';

let cached: { path: string; manifest?: AppManifest } | undefined;

/** The build's manifest, from the file the app carries; a checkout or server has none. */
export const readAppManifest = (path = runningBundle().manifest) => {
  if (!path) return undefined;

  if (cached?.path !== path) {
    let manifest: AppManifest | undefined;

    try {
      manifest = parseAppManifest(JSON.parse(readFileSync(path, 'utf8')));
    } catch {
      // An unreadable bundle manifest says nothing about the build.

      manifest = undefined;
    }

    cached = { path, manifest };
  }

  return cached.manifest;
};
