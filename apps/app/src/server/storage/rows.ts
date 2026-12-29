import { setImmediate as nextTurn } from 'node:timers/promises';

import * as z from 'zod/mini';

import type { OwnedStore } from '~/server/database/owned-store';

import type { MeasureAnswer, Measured, StoredImages } from './measure.worker';

export type StorageRows = {
  measure: () => Promise<Measured>;
  removeImages: (images: readonly Pick<StoredImages, 'entry'>[]) => Promise<void>;
};

const REMOVED = { type: 'text', text: '[Screenshot removed to save space]' };

const StoredEntrySchema = z.looseObject({
  model: z.optional(z.array(z.looseObject({ content: z.optional(z.unknown()) }))),
});

const ImageSchema = z.looseObject({ type: z.literal('image') });

const withoutImages = (record: string) => {
  const entry = z.parse(StoredEntrySchema, JSON.parse(record));

  return JSON.stringify({
    ...entry,
    model: entry.model?.map((message) =>
      Array.isArray(message.content)
        ? {
            ...message,
            content: message.content.map((block: unknown) =>
              z.safeParse(ImageSchema, block).success ? REMOVED : block,
            ),
          }
        : message,
    ),
  });
};

const measureInWorker = (path: string) =>
  new Promise<Measured>((resolve, reject) => {
    const worker = new Worker(new URL('./measure.worker.ts', import.meta.url).href);

    worker.onmessage = ({ data }: MessageEvent<MeasureAnswer>) => {
      worker.terminate();

      if (data.ok) resolve(data.measured);
      else reject(new Error('The database could not be measured.', { cause: data.error }));
    };

    worker.onerror = ({ message }) => {
      worker.terminate();
      reject(new Error('The database could not be measured.', { cause: message }));
    };

    worker.postMessage(path);
  });

// oxlint-disable-next-line visor/comments -- what Pi Durable has no call for, and what it does with an entry
/**
 * Pi Durable has no call to change an entry, and never writes one twice, so replacing the images in
 * a stored one can't lose a change of its own. A chat it has in memory keeps them until it's idle.
 */
export const createStorageRows = ({
  path,
  connection,
  access,
}: Pick<OwnedStore, 'path' | 'connection' | 'access'>): StorageRows => ({
  measure: () => measureInWorker(path),
  removeImages: async (images) => {
    for (const { entry } of images) {
      await access.run(() => {
        const stored = connection
          .query<{ record: string }, [number]>('SELECT record FROM entries WHERE id = ?')
          .get(entry);

        if (!stored) return;

        connection
          .query('UPDATE entries SET record = ? WHERE id = ?')
          .run(withoutImages(stored.record), entry);
      });
      await nextTurn();
    }
  },
});

export const removeImagesBefore = async (rows: StorageRows, before: number) =>
  rows.removeImages((await rows.measure()).images.filter(({ at }) => at < before));
