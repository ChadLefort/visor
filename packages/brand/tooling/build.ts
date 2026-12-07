import { mkdir } from 'node:fs/promises';
import { dirname, join } from 'node:path';

import { ASSETS } from './assets';
import { sameContents } from './contents';
import { rasterize } from './rasterize';
import { fileHash, outputHash, readManifest, ROOT, sourceHash, writeManifest } from './renders';

// Writes every committed brand file from its template. A raster whose template hasn't changed keeps
// its image, so the build doesn't churn pixels another machine's Chromium drew; --force redraws all.
const force = process.argv.includes('--force');
const manifest = readManifest();

const write = async (path: string, contents: string | Uint8Array) => {
  await mkdir(dirname(join(ROOT, path)), { recursive: true });
  await Bun.write(join(ROOT, path), contents);
};

const stale = ASSETS.flatMap((asset) => {
  if ('contents' in asset) return [];

  const shot = asset.shot();
  const source = sourceHash(shot);
  const recorded = manifest[asset.path];
  const current = recorded?.source === source && recorded.output === fileHash(asset.path);

  return force || !current ? [{ path: asset.path, shot, source }] : [];
});

for (const asset of ASSETS) {
  if (!('contents' in asset)) continue;

  const contents = asset.contents();

  if (!sameContents(asset.path, contents)) await write(asset.path, contents);
}

const images = await rasterize(
  ROOT,
  stale.map(({ shot }) => shot),
);

for (const [index, { path, source }] of stale.entries()) {
  const image = images[index];

  if (!image) throw new Error(`No image for ${path}`);

  await write(path, image);
  manifest[path] = { source, output: outputHash(image) };
}

await writeManifest(
  Object.fromEntries(Object.entries(manifest).toSorted(([a], [b]) => a.localeCompare(b))),
);

console.log(
  `Wrote ${ASSETS.length} brand files${stale.length ? `, rendering ${stale.map(({ path }) => path).join(', ')}` : ''}.`,
);
