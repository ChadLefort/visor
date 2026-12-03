import { randomUUID } from 'node:crypto';
import { mkdir, readdir, rename, rm, stat, utimes } from 'node:fs/promises';
import { basename, join } from 'node:path';

import { getLogger } from '@logtape/logtape';
import { RequestError } from '@visor/shared/responses';

import { requireImmichId } from './client';
import { FACES_FILE } from './faces';

const logger = getLogger(['visor', 'immich', 'photos']);

/** The frame's screen is 1280 by 800, so a photo fits inside it and is never enlarged. */
const PHOTO_BOX = { width: 1280, height: 800 } as const;
const SIZE = `${PHOTO_BOX.width}x${PHOTO_BOX.height}`;
const QUALITY = 80;
const MAX_PIXELS = 64_000_000;
const CACHE_BYTES = 400 * 1024 * 1024;

/** A photo's address never changes what it shows, so the frame's WebView keeps it for good. */
export const PHOTO_CACHE_CONTROL = 'max-age=31536000, immutable';

export const photoTag = (assetId: string) => `"${assetId}-${SIZE}-q${QUALITY}"`;

const SUFFIX = `-${SIZE}.jpg`;
const fileName = (assetId: string) => `${assetId}${SUFFIX}`;

const framePhoto = (preview: Uint8Array) =>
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

const stale = (name: string) => name.endsWith('.jpg') && !name.endsWith(SUFFIX);

// oxlint-disable-next-line visor/comments
// Photos made at an older size first, then oldest first until the directory fits, never the photo
// just made; showing a photo marks it used.
const prune = async (directory: string, maxBytes: number, keep: string) => {
  // The faces file is tiny and kept for every photo, shown or not.
  const names = (await readdir(directory).catch(() => [])).filter((name) => name !== FACES_FILE);

  const files = await Promise.all(
    names.map(async (name) => {
      const info = await stat(join(directory, name)).catch(() => undefined);

      return { name, size: info?.size ?? 0, used: info?.mtimeMs ?? 0 };
    }),
  );

  let total = files.reduce((sum, { size }) => sum + size, 0);

  const order = (file: { name: string; used: number }) => (stale(file.name) ? -1 : file.used);

  for (const file of files.sort((a, b) => order(a) - order(b))) {
    if (total <= maxBytes && !stale(file.name)) break;

    if (file.name === keep) continue;

    await rm(join(directory, file.name), { force: true });
    total -= file.size;
  }
};

export const createPhotoCache = ({
  folder: directory,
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

    await mkdir(directory, { recursive: true });

    // Written whole, then moved into place, so a reader never sees half a photo.
    const partial = `${path}.${randomUUID()}.part`;

    await Bun.write(partial, bytes);
    await rename(partial, path);
    await prune(directory, maxBytes, basename(path));

    return bytes;
  };

  const read = async (assetId: string, signal?: AbortSignal) => {
    signal?.throwIfAborted();

    const path = join(directory, fileName(requireImmichId(assetId)));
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
    response: async (assetId: string, signal?: AbortSignal, ifNoneMatch?: string | null) => {
      const headers = {
        etag: photoTag(assetId),
        'cache-control': PHOTO_CACHE_CONTROL,
      };

      if (ifNoneMatch?.split(',').some((tag) => tag.trim() === headers.etag)) {
        return new Response(null, { status: 304, headers });
      }

      const bytes = await read(assetId, signal);

      return new Response(bytes, { headers: { ...headers, 'content-type': 'image/jpeg' } });
    },
    clear: () => rm(directory, { recursive: true, force: true }),
  };
};
