import { FRAME_LIMITS, FRAME_RECENT_PHOTOS, type FrameAlbum } from '@visor/shared/frame';
import { RequestError } from '@visor/shared/responses';
import * as z from 'zod';

import { requestExternal, unexpectedAnswer } from '@/server/connectors/external-request';

import type { ImmichConfig } from './config';

const NOT_CONNECTED = 'Immich is not connected. Set it up under Bot, Connectors.';

/** Immich's ids are UUIDs; anything else never reaches a path or a file name. */
export const IMMICH_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const LIST_BYTES = 2 * 1024 * 1024;
// A page of search results carries each photo's details, so it runs to megabytes.
const SEARCH_BYTES = 8 * 1024 * 1024;
const SEARCH_PAGE = 250;
// The frame's cap fits in two pages; a few more allow for pages Immich fills short.
const SEARCH_PAGES = 6;
const PREVIEW_BYTES = 12 * 1024 * 1024;
// Immich's thumbnails are about 250 pixels on their long side.
const THUMBNAIL_BYTES = 2 * 1024 * 1024;

const AlbumsSchema = z.array(
  z.object({ id: z.string(), albumName: z.string(), assetCount: z.number().optional() }),
);

const AlbumSchema = z.object({ order: z.enum(['asc', 'desc']).optional() });

const SearchSchema = z.object({
  assets: z.object({
    items: z.array(
      z.object({
        id: z.string(),
        type: z.string(),
        isTrashed: z.boolean().optional(),
        // `visibility` since Immich 1.133, `isArchived` before it.
        visibility: z.string().optional(),
        isArchived: z.boolean().optional(),
        // As shown, after its EXIF orientation.
        width: z.number().nullable().optional(),
        height: z.number().nullable().optional(),
        // Changes when the photo's thumbnail does, as when the photo is edited.
        thumbhash: z.string().max(200).nullable().optional(),
      }),
    ),
    nextPage: z.string().nullable().optional(),
  }),
});

const FACES_BYTES = 256 * 1024;

const FacesSchema = z.array(
  z.object({
    boundingBoxX1: z.number(),
    boundingBoxY1: z.number(),
    boundingBoxX2: z.number(),
    boundingBoxY2: z.number(),
    imageWidth: z.number(),
    imageHeight: z.number(),
  }),
);

/** One face Immich found: its box in the pixels of the image it was found on. */
export type ImmichFace = z.infer<typeof FacesSchema>[number];

const AssetSchema = z.object({
  exifInfo: z.object({ orientation: z.string().nullable().optional() }).nullable().optional(),
});

/**
 * An album photo, its size as shown when Immich knows it, and a hash of its thumbnail that changes
 * when the photo does.
 */
export type ImmichPhoto = { id: string; width?: number; height?: number; thumbhash?: string };

/** Immich refused the key a permission it needs. */
export class ImmichForbiddenError extends RequestError {
  constructor(
    message = 'The Immich API key needs the album.read, asset.read and asset.view permissions.',
  ) {
    super('unavailable', message);
  }
}

/** Immich refused to search the library, which listing photos needs: the key lacks `asset.read`. */
export class ImmichSearchRefusedError extends ImmichForbiddenError {
  constructor() {
    super('The Immich API key needs the asset.read permission to list photos.');
  }
}

/** Immich refused to say where a photo's faces are: the key lacks `face.read`. */
export class ImmichFacesRefusedError extends ImmichForbiddenError {
  constructor() {
    super('The Immich API key needs the face.read permission to find faces.');
  }
}

const refused = (status: number) => {
  if (status === 401) return new RequestError('unavailable', 'Immich rejected the API key.');

  if (status === 403) return new ImmichForbiddenError();

  if (status === 404) return new RequestError('not-found', 'Immich has no such album or photo.');

  return undefined;
};

export const requireImmichId = (id: string) => {
  if (!IMMICH_ID.test(id))
    throw new RequestError('not-found', 'Immich has no such album or photo.');

  return id;
};

// Immich's API with the saved key: each call bounded in size and time, and never redirected.
const createImmichTransport = (config: () => Promise<ImmichConfig>, fetchImpl: typeof fetch) => {
  const request = async (path: string, signal?: AbortSignal, body?: unknown) => {
    const { url, key } = await config();

    if (!url || !key) throw new RequestError('unavailable', NOT_CONNECTED);

    return requestExternal(fetchImpl, {
      service: 'Immich',
      url: `${url}${path}`,
      ...(body === undefined ? {} : { method: 'POST', body: JSON.stringify(body) }),
      headers: {
        'x-api-key': key,
        accept: 'application/json, image/*',
        ...(body === undefined ? {} : { 'content-type': 'application/json' }),
      },
      signal,
      refused,
    });
  };

  const json = async <S extends z.ZodType>(
    path: string,
    schema: S,
    limit: number,
    signal?: AbortSignal,
    send?: unknown,
  ) => {
    const parsed = schema.safeParse(await (await request(path, signal, send)).json(limit));

    if (!parsed.success) throw unexpectedAnswer('Immich');

    return parsed.data;
  };

  // Search's photos a page at a time, without videos or what's trashed, archived or hidden, up to
  // `limit`. `type`, `page` and `order` work from Immich 1 to 3; Immich 3.2 deprecated them for
  // `filter`.
  const search = async (
    filter: object,
    limit: number,
    signal?: AbortSignal,
    size = SEARCH_PAGE,
  ) => {
    const photos: ImmichPhoto[] = [];
    let page = 1;

    for (let calls = 0; page && calls < SEARCH_PAGES && photos.length < limit; calls++) {
      const { assets } = await json('/api/search/metadata', SearchSchema, SEARCH_BYTES, signal, {
        ...filter,
        type: 'IMAGE',
        size,
        page,
      }).catch((error: unknown) => {
        throw error instanceof ImmichForbiddenError ? new ImmichSearchRefusedError() : error;
      });

      for (const asset of assets.items)
        if (
          asset.type === 'IMAGE' &&
          !asset.isTrashed &&
          !asset.isArchived &&
          (asset.visibility ?? 'timeline') === 'timeline' &&
          IMMICH_ID.test(asset.id)
        )
          photos.push({
            id: asset.id,
            ...(asset.width ? { width: asset.width } : {}),
            ...(asset.height ? { height: asset.height } : {}),
            ...(asset.thumbhash ? { thumbhash: asset.thumbhash } : {}),
          });

      page = Number(assets.nextPage ?? 0);
    }

    return photos.slice(0, limit);
  };

  // One of a photo's sizes as Immich made it, at most `limit` bytes.
  const image = async (assetId: string, size: string, limit: number, signal?: AbortSignal) => {
    const path = `/api/assets/${requireImmichId(assetId)}/thumbnail?size=${size}`;
    const answer = await request(path, signal);

    return answer.bytes(
      limit,
      () => new RequestError('unavailable', 'Immich sent a photo that was too big or too slow.'),
    );
  };

  return { json, search, image };
};

/** Immich's API, read with the saved key, never reading or waiting longer than each call allows. */
export const createImmichClient = (
  config: () => Promise<ImmichConfig>,
  fetchImpl: typeof fetch = fetch,
) => {
  const { json, search, image } = createImmichTransport(config, fetchImpl);

  return {
    configured: async () => {
      const { url, key } = await config();

      return Boolean(url && key);
    },
    albums: async (signal?: AbortSignal): Promise<FrameAlbum[]> =>
      (await json('/api/albums', AlbumsSchema, LIST_BYTES, signal))
        .map(({ id, albumName, assetCount }) => ({
          id,
          name: albumName.slice(0, FRAME_LIMITS.title),
          count: assetCount ?? 0,
        }))
        .sort((a, b) => a.name.localeCompare(b.name)),
    /**
     * An album's photos, in the album's own order, without videos. Since Immich 2 an album no
     * longer lists its photos, so they come from search.
     */
    assets: async (albumId: string, signal?: AbortSignal) => {
      const id = requireImmichId(albumId);
      const { order = 'desc' } = await json(`/api/albums/${id}`, AlbumSchema, LIST_BYTES, signal);

      return search({ albumIds: [id], order }, FRAME_LIMITS.photos, signal);
    },
    /**
     * The library's newest `FRAME_RECENT_PHOTOS` photos on the timeline, newest first: none that
     * are archived, hidden, locked or trashed.
     */
    recent: (signal?: AbortSignal) =>
      search(
        { visibility: 'timeline', withDeleted: false, order: 'desc' },
        FRAME_RECENT_PHOTOS,
        signal,
      ),
    /** The newest photo on the timeline, if any, to try a permission on. */
    sample: async (signal?: AbortSignal) =>
      (
        await search({ visibility: 'timeline', withDeleted: false, order: 'desc' }, 1, signal, 5)
      )[0],
    /** The faces Immich found in a photo, which needs the key's `face.read` permission. */
    faces: (assetId: string, signal?: AbortSignal) =>
      json(`/api/faces?id=${requireImmichId(assetId)}`, FacesSchema, FACES_BYTES, signal).catch(
        (error: unknown) => {
          throw error instanceof ImmichForbiddenError ? new ImmichFacesRefusedError() : error;
        },
      ),
    /** A photo's EXIF orientation, 1 to 8, when it has one. */
    orientation: async (assetId: string, signal?: AbortSignal) => {
      const path = `/api/assets/${requireImmichId(assetId)}`;
      const { exifInfo } = await json(path, AssetSchema, LIST_BYTES, signal);
      const orientation = Number(exifInfo?.orientation);

      return Number.isInteger(orientation) && orientation >= 1 && orientation <= 8
        ? orientation
        : undefined;
    },
    /** A photo's `preview` size, about 1440 pixels on its long side. */
    preview: (assetId: string, signal?: AbortSignal) =>
      image(assetId, 'preview', PREVIEW_BYTES, signal),
    /** A photo's `thumbnail` size, about 250 pixels on its long side. */
    thumbnail: (assetId: string, signal?: AbortSignal) =>
      image(assetId, 'thumbnail', THUMBNAIL_BYTES, signal),
  };
};

export type ImmichClient = ReturnType<typeof createImmichClient>;
