import { randomUUID } from 'node:crypto';
import { mkdir, rename } from 'node:fs/promises';
import { join } from 'node:path';

import { getLogger } from '@logtape/logtape';
import * as z from 'zod';

import {
  type ImmichClient,
  type ImmichFace,
  ImmichForbiddenError,
  type ImmichPhoto,
} from './client';

const logger = getLogger(['visor', 'immich', 'faces']);

/** Where to keep a photo when it's cropped, from 0 to 1 across and down the photo as shown. */
export type Focus = [x: number, y: number];

/** Kept beside the frame's photos, so `clear` takes it with them. */
export const FACES_FILE = 'faces.json';

// Faces are found after a photo is added, so a photo without any is asked about again a day on.
const RECHECK_MS = 24 * 60 * 60_000;
const KEPT = 2000;
const CONCURRENCY = 4;
/** How long an album's list waits for faces; the rest arrive by its next reading. */
const BUDGET_MS = 5000;

// Where a point of the stored image lands once its EXIF orientation turns or flips it.
const ORIENTED: Record<number, (x: number, y: number) => Focus> = {
  1: (x, y) => [x, y],
  2: (x, y) => [1 - x, y],
  3: (x, y) => [1 - x, 1 - y],
  4: (x, y) => [x, 1 - y],
  5: (x, y) => [y, x],
  6: (x, y) => [1 - y, x],
  7: (x, y) => [1 - y, 1 - x],
  8: (x, y) => [y, 1 - x],
};

const shape = (width: number, height: number) => Math.sign(width - height);

const unit = (value: number) => Math.min(Math.max(value, 0), 1);

const round = (value: number) => Math.round(value * 1000) / 1000;

/**
 * Whether a face was found on the photo before its EXIF orientation turned it: its image is wide
 * where the photo as shown is tall, or the other way round.
 */
const turned = (face: ImmichFace, photo: ImmichPhoto) => {
  if (!photo.width || !photo.height) return false;

  const found = shape(face.imageWidth, face.imageHeight);
  const shown = shape(photo.width, photo.height);

  return found !== 0 && shown !== 0 && found !== shown;
};

export const needsOrientation = (faces: ImmichFace[], photo: ImmichPhoto) =>
  faces.some((face) => turned(face, photo));

/**
 * The center of the faces, weighted by area so a big face counts more than one far behind it.
 * Each box is read against the size of the image it was found on, so faces found on a preview of
 * another size land the same. Undefined when there are no faces, or a turned face can't be placed.
 */
export const faceFocus = (
  faces: ImmichFace[],
  photo: ImmichPhoto,
  orientation?: number,
): Focus | undefined => {
  let x = 0;
  let y = 0;
  let total = 0;

  for (const face of faces) {
    const { imageWidth, imageHeight } = face;
    const width = (face.boundingBoxX2 - face.boundingBoxX1) / imageWidth;
    const height = (face.boundingBoxY2 - face.boundingBoxY1) / imageHeight;

    if (!(imageWidth > 0 && imageHeight > 0 && width > 0 && height > 0)) continue;

    let center: Focus = [
      unit((face.boundingBoxX1 + face.boundingBoxX2) / 2 / imageWidth),
      unit((face.boundingBoxY1 + face.boundingBoxY2) / 2 / imageHeight),
    ];

    if (turned(face, photo)) {
      // Only orientations 5 to 8 swap width and height.
      const orient = orientation && orientation >= 5 ? ORIENTED[orientation] : undefined;

      if (!orient) return undefined;

      center = orient(...center);
    }

    const weight = width * height;

    x += center[0] * weight;
    y += center[1] * weight;
    total += weight;
  }

  return total > 0 ? [round(x / total), round(y / total)] : undefined;
};

// Waits for `work` at most `ms`, without leaving a timer behind.
const within = async (work: Promise<void>, ms: number) => {
  let timer: ReturnType<typeof setTimeout> | undefined;

  await Promise.race([work, new Promise<void>((resolve) => (timer = setTimeout(resolve, ms)))]);
  clearTimeout(timer);
};

const FocusSchema = z.tuple([z.number().min(0).max(1), z.number().min(0).max(1)]);

const StoredSchema = z.object({
  v: z.literal(1),
  faces: z.record(z.string(), z.object({ focus: FocusSchema.optional(), at: z.number() })),
});

type Entry = z.infer<typeof StoredSchema>['faces'][string];

// One photo's focus, asked of Immich, and when.
const ask = async (
  client: Pick<ImmichClient, 'faces' | 'orientation'>,
  photo: ImmichPhoto,
  at: number,
): Promise<Entry> => {
  const faces = await client.faces(photo.id);

  const orientation = needsOrientation(faces, photo)
    ? await client.orientation(photo.id).catch(() => undefined)
    : undefined;

  const focus = faceFocus(faces, photo, orientation);

  return { ...(focus ? { focus } : {}), at };
};

type FaceCacheOptions = {
  folder: string;
  client: Pick<ImmichClient, 'faces' | 'orientation'>;
  now?: () => number;
  budgetMs?: number;
};

/**
 * Each photo's focus, asked of Immich once and kept on disk beside the frame's photos. A photo
 * without faces is asked about again a day later, since Immich may find them after it's added.
 */
export const createFaceCache = ({
  folder,
  client,
  now = Date.now,
  budgetMs = BUDGET_MS,
}: FaceCacheOptions) => {
  const path = join(folder, FACES_FILE);
  let entries: Map<string, Entry> | undefined;
  let running: Promise<void> | undefined;
  let refused = false;

  const load = async () => {
    if (entries) return entries;

    const stored = await Bun.file(path)
      .json()
      .catch(() => undefined);

    const parsed = StoredSchema.safeParse(stored);

    entries = new Map(parsed.success ? Object.entries(parsed.data.faces) : []);

    return entries;
  };

  // The most recently asked first, so a switched album keeps the last one's faces for a while.
  const save = async (held: Map<string, Entry>) => {
    const kept = [...held].sort(([, a], [, b]) => b.at - a.at).slice(0, KEPT);
    const partial = `${path}.${randomUUID()}.part`;

    await mkdir(folder, { recursive: true });
    await Bun.write(partial, JSON.stringify({ v: 1, faces: Object.fromEntries(kept) }));
    await rename(partial, path);
  };

  // A few at a time; the first failure, such as a key without `face.read`, stops the rest.
  const askAll = async (held: Map<string, Entry>, due: ImmichPhoto[]) => {
    const queue = [...due];
    let failed = false;

    const worker = async () => {
      for (let photo = queue.shift(); photo && !failed; photo = queue.shift()) {
        try {
          held.set(photo.id, await ask(client, photo, now()));
          refused = false;
        } catch (error) {
          failed = true;
          refused = error instanceof ImmichForbiddenError;
          logger.warning('Immich faces could not be read: {error}', {
            error: error instanceof Error ? error.message : 'unknown',
          });
        }
      }
    };

    await Promise.all(Array.from({ length: CONCURRENCY }, worker));

    // Cleared meanwhile for another server: these faces are that one's no more.
    if (held !== entries) return;

    await save(held).catch((error: unknown) => {
      logger.warning('Immich faces could not be kept: {error}', {
        error: error instanceof Error ? error.name : 'unknown',
      });
    });
  };

  return {
    /** The focus of each photo that has faces, waiting at most `budgetMs` for any not yet asked. */
    focus: async (photos: ImmichPhoto[]) => {
      const held = await load();

      const due = photos.filter(({ id }) => {
        const entry = held.get(id);

        return !entry || (!entry.focus && now() - entry.at >= RECHECK_MS);
      });

      if (due.length && !running)
        running = askAll(held, due).finally(() => {
          running = undefined;
        });

      if (running) await within(running, budgetMs);

      return new Map(
        photos.flatMap(({ id }) => {
          const focus = held.get(id)?.focus;

          return focus ? [[id, focus] as const] : [];
        }),
      );
    },
    /** A new server: its faces go with its photos. */
    clear: () => {
      entries = new Map();
      refused = false;
    },
    /** Whether Immich last refused to say where faces are, for want of `face.read`. */
    refused: () => refused,
  };
};
