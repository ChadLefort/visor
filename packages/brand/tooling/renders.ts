import { createHash } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';

import * as z from 'zod/mini';

import type { Shot } from './rasterize';

export const ROOT = resolve(import.meta.dir, '../../..');

// Chromium's pixels differ a little between machines, so a raster isn't rendered again to check it.
// This file records, for each raster, a hash of everything its template drew from and a hash of the
// image the build wrote; a raster is current while both still match.
const MANIFEST = 'packages/brand/renders.json';

const ManifestSchema = z.record(z.string(), z.object({ source: z.string(), output: z.string() }));

export type Manifest = z.infer<typeof ManifestSchema>;

const sha256 = (...parts: (string | Uint8Array)[]) => {
  const hash = createHash('sha256');

  for (const part of parts) hash.update(part);

  return hash.digest('hex');
};

/** A hash of what a shot draws from: its page, its size and the bytes of every file it loads. */
export const sourceHash = (shot: Shot) =>
  sha256(
    shot.html,
    JSON.stringify([shot.width, shot.height, shot.scale, shot.type, shot.quality ?? null]),
    ...Object.entries(shot.files)
      .toSorted(([a], [b]) => a.localeCompare(b))
      .flatMap(([url, path]) => [url, readFileSync(join(ROOT, path))]),
  );

/** A hash of the committed file at `path`, or undefined when there isn't one. */
export const fileHash = (path: string) => {
  const file = join(ROOT, path);

  return existsSync(file) ? sha256(readFileSync(file)) : undefined;
};

export const outputHash = (bytes: Uint8Array) => sha256(bytes);

export const readManifest = (): Manifest => {
  const file = join(ROOT, MANIFEST);

  return existsSync(file) ? ManifestSchema.parse(JSON.parse(readFileSync(file, 'utf8'))) : {};
};

export const writeManifest = (manifest: Manifest) =>
  Bun.write(join(ROOT, MANIFEST), `${JSON.stringify(manifest, null, 2)}\n`);
