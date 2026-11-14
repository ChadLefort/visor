import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import { ASSETS } from './assets';
import { fileHash, readManifest, ROOT, sourceHash } from './renders';

const encoder = new TextEncoder();

const same = (path: string, expected: Uint8Array) => {
  try {
    return Buffer.compare(readFileSync(join(ROOT, path)), expected) === 0;
  } catch {
    return false;
  }
};

/** Every committed brand file that differs from what `bun run brand:build` would write. */
export const brandDrift = () => {
  const manifest = readManifest();

  return ASSETS.flatMap((asset) => {
    if ('contents' in asset) {
      const contents = asset.contents();

      return same(asset.path, typeof contents === 'string' ? encoder.encode(contents) : contents)
        ? []
        : [`${asset.path} differs from its template`];
    }

    const recorded = manifest[asset.path];

    if (recorded?.source !== sourceHash(asset.shot()))
      return [`${asset.path} was rendered from an older template`];

    return recorded.output === fileHash(asset.path)
      ? []
      : [`${asset.path} isn't the image the build rendered`];
  });
};

if (import.meta.main) {
  const drift = brandDrift();

  if (drift.length > 0) {
    console.error(`${drift.join('\n')}\nRun bun run brand:build and commit what it writes.`);
    process.exit(1);
  }

  console.log(`${ASSETS.length} brand files are current.`);
}
