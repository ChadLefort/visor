import { readFileSync } from 'node:fs';

import { parseAppManifest } from '@visor/shared/build/app-manifest';
import type { AppManifest } from '@visor/shared/build/app-manifest';

import { runningBundle } from '~/server/runtime/app-bundle';

let cached: { path: string; manifest?: AppManifest } | undefined;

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
