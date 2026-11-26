import { readFile } from 'node:fs/promises';

import {
  IMAGE_TYPES,
  type ImageAttachment,
  MAX_IMAGE_LENGTH,
  MAX_IMAGES,
} from '@visor/shared/images/attachments';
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

const EXT_TO_MIME: Record<string, ImageAttachment['mimeType']> = {
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.gif': 'image/gif',
};

const resolveImageMimeType = (
  uri: string,
  declared?: string,
): ImageAttachment['mimeType'] | undefined => {
  const normalized = declared?.trim().toLowerCase();

  if (normalized && VALID_MIME_TYPES.has(normalized))
    return normalized as ImageAttachment['mimeType'];

  const lower = uri.toLowerCase();

  for (const [ext, mime] of Object.entries(EXT_TO_MIME)) {
    if (lower.endsWith(ext)) return mime;
  }

  return undefined;
};

export const createLocalImageLoader = () => {
  const cache = new Map<string, ImageAttachment>();

  const loadOne = async (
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

  /** Resolves local image references confined to `root` onto matching messages. */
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
          await Promise.all(refs.slice(0, remaining).map((ref) => loadOne(root, ref)))
        ).filter((item): item is ImageAttachment => Boolean(item));

        if (loaded.length === 0) return message;

        return { ...message, images: [...existing, ...loaded] };
      }),
    );
  };

  return { attach };
};

export type LocalImageLoader = ReturnType<typeof createLocalImageLoader>;
