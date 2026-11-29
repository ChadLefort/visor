import { readFile } from 'node:fs/promises';

import { IMAGE_TYPES, MAX_IMAGE_LENGTH, MAX_IMAGES } from '@visor/shared/images/attachments';
import type { ImageAttachment } from '@visor/shared/images/attachments';
import { imageType } from '@visor/shared/images/local-images';
import type { Message } from '@visor/shared/types';

import { assertSafeTranscriptFile } from './safe-fs';

export type PendingLocalImage = {
  messageId: string;
  uri: string;
  mimeType?: string;
};

const VALID_MIME_TYPES = new Set<string>(IMAGE_TYPES);
const MAX_RAW_IMAGE_BYTES = Math.floor((MAX_IMAGE_LENGTH * 3) / 4);
const MAX_CACHE_ENTRIES = 64;

const asImageMimeType = (value: string | undefined): ImageAttachment['mimeType'] | undefined =>
  value && VALID_MIME_TYPES.has(value) ? (value as ImageAttachment['mimeType']) : undefined;

const resolveImageMimeType = (
  uri: string,
  declared?: string,
): ImageAttachment['mimeType'] | undefined =>
  asImageMimeType(declared?.trim().toLowerCase()) ?? asImageMimeType(imageType(uri));

const loadLocalImage = async (
  cache: Map<string, ImageAttachment>,
  root: string,
  ref: PendingLocalImage,
): Promise<ImageAttachment | undefined> => {
  const mimeType = resolveImageMimeType(ref.uri, ref.mimeType);

  if (!mimeType) return undefined;

  const safe = await assertSafeTranscriptFile(root, ref.uri).catch(() => undefined);

  if (!safe || safe.size === 0 || safe.size > MAX_RAW_IMAGE_BYTES) return undefined;

  const cacheKey = `${safe.path}:${safe.mtimeMs}`;
  const cached = cache.get(cacheKey);

  if (cached) return cached;

  const buffer = await readFile(safe.path).catch(() => undefined);

  if (!buffer || buffer.length === 0 || buffer.length > MAX_RAW_IMAGE_BYTES) return undefined;

  const data = buffer.toString('base64');

  if (data.length > MAX_IMAGE_LENGTH) return undefined;

  const attachment: ImageAttachment = { mimeType, data };

  if (cache.size >= MAX_CACHE_ENTRIES) {
    const oldest = cache.keys().next();

    if (!oldest.done) cache.delete(oldest.value);
  }

  cache.set(cacheKey, attachment);

  return attachment;
};

export const createLocalImageLoader = () => {
  const cache = new Map<string, ImageAttachment>();

  const attach = async (
    root: string,
    messages: readonly Message[],
    pending: readonly PendingLocalImage[] | undefined,
  ): Promise<Message[]> => {
    if (!pending || pending.length === 0) return [...messages];

    const byMessage = new Map<string, PendingLocalImage[]>();

    for (const ref of pending) {
      const list = byMessage.get(ref.messageId);

      if (list) list.push(ref);
      else byMessage.set(ref.messageId, [ref]);
    }

    return Promise.all(
      messages.map(async (message) => {
        const refs = byMessage.get(message.id);

        if (!refs || refs.length === 0) return message;

        const existing = message.images ?? [];
        const remaining = MAX_IMAGES - existing.length;

        if (remaining <= 0) return message;

        const loaded = (
          await Promise.all(refs.slice(0, remaining).map((ref) => loadLocalImage(cache, root, ref)))
        ).filter((item): item is ImageAttachment => Boolean(item));

        if (loaded.length === 0) return message;

        return { ...message, images: [...existing, ...loaded] };
      }),
    );
  };

  return { attach };
};

export type LocalImageLoader = ReturnType<typeof createLocalImageLoader>;
