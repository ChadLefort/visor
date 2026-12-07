import { ASSETS } from './assets';
import { sameContents } from './contents';
import { fileHash, readManifest, sourceHash } from './renders';

export const brandDrift = () => {
  const manifest = readManifest();

  return ASSETS.flatMap((asset) => {
    if ('contents' in asset) {
      return sameContents(asset.path, asset.contents())
        ? []
        : [`${asset.path} differs from its template`];
    }

    const recorded = manifest[asset.path];

    if (recorded?.source !== sourceHash(asset.shot())) {
      return [`${asset.path} was rendered from an older template`];
    }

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
