import { randomUUID } from 'node:crypto';
import { mkdir, rename } from 'node:fs/promises';
import { join } from 'node:path';

import { getLogger } from '@logtape/logtape';
import { FRAME_PHOTO_FOCUS } from '@visor/shared/frame';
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
// A photo whose faces couldn't be read is asked again an hour later, then twice as long each time.
const RETRY_MS = 60 * 60_000;
const KEPT = 2000;
const CONCURRENCY = 4;
const SUBJECT_CONCURRENCY = 2;
/** How long one photo's thumbnail and subject may take. */
const SUBJECT_MS = 10_000;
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

const EntrySchema = z.object({
  /** Where the faces are, when Immich found any. */
  focus: FocusSchema.optional(),
  /** When Immich was last asked about faces, or last failed to answer. */
  at: z.number(),
  /** How many times in a row asking about faces failed, other than for want of permission. */
  failed: z.number().int().min(1).optional(),
  /**
   * The center of the photo's subject, worked out from its pixels once Immich found no faces:
   * without `focus` when no subject stood out, or `failed` when the photo couldn't be read. `hash`
   * is the photo's thumbhash then, so an edited photo is looked at again.
   */
  subject: z
    .object({
      focus: FocusSchema.optional(),
      hash: z.string().optional(),
      at: z.number(),
      failed: z.literal(true).optional(),
    })
    .optional(),
});

// Version 1 had only `focus` and `at`, which still read the same.
const StoredSchema = z.object({ v: z.literal(1), faces: z.record(z.string(), EntrySchema) });

type Entry = z.infer<typeof EntrySchema>;

const DEFAULT_FOCUS: Focus = [...FRAME_PHOTO_FOCUS];

// One photo's faces' focus, asked of Immich: undefined when it found none.
const ask = async (client: Pick<ImmichClient, 'faces' | 'orientation'>, photo: ImmichPhoto) => {
  const faces = await client.faces(photo.id);

  const orientation = needsOrientation(faces, photo)
    ? await client.orientation(photo.id).catch(() => undefined)
    : undefined;

  return faceFocus(faces, photo, orientation);
};

const facesDue = (entry: Entry | undefined, now: number) => {
  if (!entry) return true;

  // Failing again and again, asked less and less often.
  if (entry.failed)
    return now - entry.at >= Math.min(RETRY_MS * 2 ** (entry.failed - 1), RECHECK_MS);

  return !entry.focus && now - entry.at >= RECHECK_MS;
};

// Faces answered and none found, and no subject yet for the photo as it is now. One that couldn't
// be read is tried again a day later.
const subjectDue = (entry: Entry | undefined, photo: ImmichPhoto, now: number) => {
  if (!entry || entry.focus || entry.failed) return false;

  const { subject } = entry;

  return (
    !subject ||
    subject.hash !== photo.thumbhash ||
    Boolean(subject.failed && now - subject.at >= RECHECK_MS)
  );
};

// What the frame is told: the faces, else the subject, else the default once both came back
// empty. Nothing while either is still to come.
const shownFocus = (entry: Entry | undefined, photo: ImmichPhoto) => {
  if (entry?.focus) return entry.focus;

  const subject = entry?.subject;

  if (!subject || subject.hash !== photo.thumbhash) return undefined;

  return subject.focus ?? DEFAULT_FOCUS;
};

const reason = (error: unknown) => (error instanceof Error ? error.message : 'unknown');

/** The center of a photo's subject from its pixels, or undefined when none stands out. */
export type SubjectFinder = (assetId: string, signal: AbortSignal) => Promise<Focus | undefined>;

type FaceCacheOptions = {
  folder: string;
  client: Pick<ImmichClient, 'faces' | 'orientation'>;
  subject: SubjectFinder;
  now?: () => number;
  budgetMs?: number;
};

// Runs `work` on each item, `concurrency` at a time, until the items run out or `stopped` says so.
const eachOf = async <T>(
  items: T[],
  concurrency: number,
  work: (item: T) => Promise<void>,
  stopped: () => boolean,
) => {
  const queue = [...items];

  const worker = async () => {
    for (let item = queue.shift(); item !== undefined && !stopped(); item = queue.shift())
      await work(item);
  };

  await Promise.all(Array.from({ length: concurrency }, worker));
};

type Asking = {
  client: Pick<ImmichClient, 'faces' | 'orientation'>;
  subject: SubjectFinder;
  now: () => number;
};

/**
 * Asks Immich about each photo's faces, a few at a time. A refusal, from a key without `face.read`,
 * stops the rest; any other failure skips the photo until it's due again. Answers whether Immich
 * refused, or undefined when no photo said either way.
 */
const askFaces = async ({ client, now }: Asking, held: Map<string, Entry>, due: ImmichPhoto[]) => {
  const failures: string[] = [];
  let stopped = false;
  let answered = false;

  await eachOf(
    due,
    CONCURRENCY,
    async (photo) => {
      const previous = held.get(photo.id);
      const subject = previous?.subject ? { subject: previous.subject } : {};

      try {
        const focus = await ask(client, photo);

        held.set(photo.id, { ...(focus ? { focus } : subject), at: now() });
        answered = true;
      } catch (error) {
        if (error instanceof ImmichForbiddenError) {
          stopped = true;

          return;
        }

        failures.push(reason(error));
        held.set(photo.id, { ...subject, at: now(), failed: (previous?.failed ?? 0) + 1 });
      }
    },
    () => stopped,
  );

  if (stopped)
    logger.warning(
      'Immich refused to say where faces are: the API key needs the face.read permission.',
    );

  if (failures.length)
    logger.warning('Faces of {count} Immich photos could not be read, to ask later: {error}', {
      count: failures.length,
      error: failures[0],
    });

  return stopped || (answered ? false : undefined);
};

/**
 * Works out the subject of each photo due one, fewer at a time than faces and each bounded in time.
 * A photo that can't be read has no subject. Answers whether any was due.
 */
const findSubjects = async (
  { subject, now }: Asking,
  held: Map<string, Entry>,
  photos: ImmichPhoto[],
) => {
  const failures: string[] = [];
  let stopped = false;
  const due = photos.filter((photo) => subjectDue(held.get(photo.id), photo, now()));

  const found = (photo: ImmichPhoto, result: NonNullable<Entry['subject']>) => {
    const entry = held.get(photo.id);

    if (entry) held.set(photo.id, { ...entry, subject: result });
  };

  await eachOf(
    due,
    SUBJECT_CONCURRENCY,
    async (photo) => {
      const hash = photo.thumbhash ? { hash: photo.thumbhash } : {};

      try {
        const focus = await subject(photo.id, AbortSignal.timeout(SUBJECT_MS));

        found(photo, { ...(focus ? { focus } : {}), ...hash, at: now() });
      } catch (error) {
        // Without `asset.view` no photo can be read; the frame says so when it loads one.
        if (error instanceof ImmichForbiddenError) {
          stopped = true;

          return;
        }

        failures.push(reason(error));
        found(photo, { ...hash, at: now(), failed: true });
      }
    },
    () => stopped,
  );

  if (failures.length)
    logger.warning('{count} Immich photos could not be read for their subject: {error}', {
      count: failures.length,
      error: failures[0],
    });

  return due.length > 0;
};

// The cache's entries, read from disk once and written back whole.
const createFaceStore = (folder: string) => {
  const path = join(folder, FACES_FILE);
  let entries: Map<string, Entry> | undefined;

  // The most recently asked first, so a switched album keeps the last one's faces for a while.
  // Cleared meanwhile for another server, these are that one's no more and aren't kept.
  const save = async (held: Map<string, Entry>) => {
    if (held !== entries) return;

    const kept = [...held].sort(([, a], [, b]) => b.at - a.at).slice(0, KEPT);
    const partial = `${path}.${randomUUID()}.part`;

    await mkdir(folder, { recursive: true });
    await Bun.write(partial, JSON.stringify({ v: 1, faces: Object.fromEntries(kept) }));
    await rename(partial, path);
  };

  return {
    load: async () => {
      if (entries) return entries;

      const stored = await Bun.file(path)
        .json()
        .catch(() => undefined);

      const parsed = StoredSchema.safeParse(stored);

      entries = new Map(parsed.success ? Object.entries(parsed.data.faces) : []);

      return entries;
    },
    keep: (held: Map<string, Entry>) =>
      save(held).catch((error: unknown) => {
        logger.warning('Immich faces could not be kept: {error}', {
          error: error instanceof Error ? error.name : 'unknown',
        });
      }),
    clear: () => {
      entries = new Map();
    },
  };
};

/**
 * Each photo's focus, kept on disk beside the frame's photos: its faces, asked of Immich once, or
 * for a photo without faces the center of its subject, worked out once from its thumbnail. A photo
 * without faces is asked about again a day later, since Immich may find them after it's added.
 */
export const createFaceCache = ({
  folder,
  client,
  subject,
  now = Date.now,
  budgetMs = BUDGET_MS,
}: FaceCacheOptions) => {
  const store = createFaceStore(folder);
  const asking: Asking = { client, subject, now };
  let running: { faces: Promise<void>; all: Promise<void> } | undefined;
  let refused = false;

  // Faces first, kept as soon as they're known; then the subjects of photos without any.
  const work = (held: Map<string, Entry>, due: ImmichPhoto[], at: number) => {
    const faces = askFaces(
      asking,
      held,
      due.filter(({ id }) => facesDue(held.get(id), at)),
    ).then(async (refusal) => {
      refused = refusal ?? refused;
      await store.keep(held);
    });

    const all = faces
      .then(async () => {
        if (await findSubjects(asking, held, due)) await store.keep(held);
      })
      .finally(() => {
        running = undefined;
      });

    return { faces, all };
  };

  return {
    /**
     * The focus of each photo whose faces, or failing those its subject, are known, waiting at most
     * `budgetMs` for faces not yet asked. Subjects are worked out after, never held for.
     */
    focus: async (photos: ImmichPhoto[]) => {
      const held = await store.load();
      const at = now();

      const due = photos.filter(
        (photo) => facesDue(held.get(photo.id), at) || subjectDue(held.get(photo.id), photo, at),
      );

      if (due.length && !running) running = work(held, due, at);

      if (running) await within(running.faces, budgetMs);

      return new Map(
        photos.flatMap((photo) => {
          const focus = shownFocus(held.get(photo.id), photo);

          return focus ? [[photo.id, focus] as const] : [];
        }),
      );
    },
    /** Once faces and subjects being worked out are done. */
    settled: () => running?.all ?? Promise.resolve(),
    /** Asks Immich about one photo's faces, to learn straight away whether the key may. */
    probe: async (assetId: string) => {
      try {
        await client.faces(assetId);
        refused = false;
      } catch (error) {
        if (error instanceof ImmichForbiddenError) refused = true;
      }
    },
    /** A new server: its faces go with its photos. */
    clear: () => {
      store.clear();
      refused = false;
    },
    /** Whether Immich last refused to say where faces are, for want of `face.read`. */
    refused: () => refused,
  };
};
