import { randomUUID } from 'node:crypto';
import { mkdir, readdir, rename, rm, stat, utimes } from 'node:fs/promises';
import { basename, join } from 'node:path';

import { getLogger } from '@logtape/logtape';
import { RequestError } from '@visor/shared/responses';

import { requireImmichId } from './client';
import { FACES_FILE } from './faces';

const logger = getLogger(['visor', 'immich', 'photos']);

/** The frame's screen is 1280 by 800, so a photo fits inside it and is never enlarged. */
export const PHOTO_BOX = { width: 1280, height: 800 } as const;
const SIZE = `${PHOTO_BOX.width}x${PHOTO_BOX.height}`;
const QUALITY = 80;
const MAX_PIXELS = 64_000_000;
const CACHE_BYTES = 400 * 1024 * 1024;

/** A photo's address never changes what it shows, so the frame's WebView keeps it for good. */
export const PHOTO_CACHE_CONTROL = 'max-age=31536000, immutable';

/** Strong, and keyed by the asset and the box it was made to fit, so no older size is reused. */
export const photoTag = (assetId: string) => `"${assetId}-${SIZE}-q${QUALITY}"`;

const SUFFIX = `-${SIZE}.jpg`;
const fileName = (assetId: string) => `${assetId}${SUFFIX}`;

/** A preview shrunk to fit inside the frame's screen as a JPEG; smaller photos keep their size. */
export const framePhoto = (preview: Uint8Array) =>
  new Bun.Image(preview, { maxPixels: MAX_PIXELS })
    .resize(PHOTO_BOX.width, PHOTO_BOX.height, { fit: 'inside', withoutEnlargement: true })
    .jpeg({ quality: QUALITY })
    .bytes()
    // Copied onto a plain ArrayBuffer, which a Response takes as its body.
    .then((bytes) => new Uint8Array(bytes));

type PhotoCacheOptions = {
  folder: string;
  preview: (assetId: string) => Promise<Uint8Array>;
  maxBytes?: number;
};

// A photo made for an older size, which no request names any more.
const stale = (name: string) => name.endsWith('.jpg') && !name.endsWith(SUFFIX);

// Photos made at an older size first, then oldest first until the folder fits, never the photo
// just made; showing a photo marks it used.
const prune = async (folder: string, maxBytes: number, keep: string) => {
  // The faces file is tiny and kept for every photo, shown or not.
  const names = (await readdir(folder).catch(() => [])).filter((name) => name !== FACES_FILE);

  const files = await Promise.all(
    names.map(async (name) => {
      const info = await stat(join(folder, name)).catch(() => undefined);

      return { name, size: info?.size ?? 0, used: info?.mtimeMs ?? 0 };
    }),
  );

  let total = files.reduce((sum, { size }) => sum + size, 0);

  const order = (file: { name: string; used: number }) => (stale(file.name) ? -1 : file.used);

  for (const file of files.sort((a, b) => order(a) - order(b))) {
    if (total <= maxBytes && !stale(file.name)) break;

    if (file.name === keep) continue;

    await rm(join(folder, file.name), { force: true });
    total -= file.size;
  }
};

/**
 * Frame-sized photos on disk under the profile, made once from Immich's preview and capped at
 * `maxBytes`, dropping the least recently shown first.
 */
export const createPhotoCache = ({
  folder,
  preview,
  maxBytes = CACHE_BYTES,
}: PhotoCacheOptions) => {
  const making = new Map<string, Promise<Uint8Array<ArrayBuffer>>>();

  // Not cancelled with one request: others may be waiting on it, and it lands in the cache anyway.
  const make = async (assetId: string, path: string) => {
    const bytes = await framePhoto(await preview(assetId)).catch((error: unknown) => {
      if (error instanceof RequestError) throw error;

      logger.warning('An Immich photo could not be resized: {error}', { error });
      throw new RequestError('unavailable', "Immich's photo could not be read.");
    });

    await mkdir(folder, { recursive: true });

    // Written whole, then moved into place, so a reader never sees half a photo.
    const partial = `${path}.${randomUUID()}.part`;

    await Bun.write(partial, bytes);
    await rename(partial, path);
    await prune(folder, maxBytes, basename(path));

    return bytes;
  };

  const read = async (assetId: string, signal?: AbortSignal) => {
    signal?.throwIfAborted();

    const path = join(folder, fileName(requireImmichId(assetId)));
    const file = Bun.file(path);

    if (await file.exists()) {
      const now = new Date();

      await utimes(path, now, now).catch(() => {
        // Pruned between the check and the touch; the bytes below fail the same way.
      });

      return new Uint8Array(await file.arrayBuffer());
    }

    const pending = making.get(assetId) ?? make(assetId, path);

    making.set(assetId, pending);

    try {
      return await pending;
    } finally {
      making.delete(assetId);
    }
  };

  return {
    read,
    /** The photo as the frame loads it: a 304 when it already holds this one. */
    response: async (assetId: string, signal?: AbortSignal, ifNoneMatch?: string | null) => {
      const headers = {
        etag: photoTag(assetId),
        'cache-control': PHOTO_CACHE_CONTROL,
      };

      if (ifNoneMatch?.split(',').some((tag) => tag.trim() === headers.etag))
        return new Response(null, { status: 304, headers });

      const bytes = await read(assetId, signal);

      return new Response(bytes, { headers: { ...headers, 'content-type': 'image/jpeg' } });
    },
    /** A new server or none: its photos go too. */
    clear: () => rm(folder, { recursive: true, force: true }),
  };
};
