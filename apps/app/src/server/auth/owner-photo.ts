import { rm } from 'node:fs/promises';

import { writeFileAtomic } from '@visor/shared/files/write-atomic.node';
import { isMissing } from '@visor/shared/fs-errors';
import { RequestError } from '@visor/shared/responses';

import { profilePaths } from '~/server/database/profile-paths';
import { sniffImageType } from '~/server/images/sniff';

export const MAX_PHOTO_BYTES = 1_000_000;

const PHOTO_TYPES = new Set(['image/png', 'image/jpeg', 'image/webp']);

export const photoType = (bytes: Uint8Array) => {
  const type = sniffImageType(bytes);

  return type && PHOTO_TYPES.has(type) ? type : undefined;
};

export const createOwnerPhoto = (database: string) => {
  const path = profilePaths(database).ownerPhoto;

  const read = async () => {
    try {
      const bytes = await Bun.file(path).bytes();
      const type = photoType(bytes);

      return type && bytes.byteLength <= MAX_PHOTO_BYTES ? { bytes, type } : undefined;
    } catch (error) {
      if (isMissing(error)) return undefined;

      throw error;
    }
  };

  return {
    read,
    write: async (bytes: Uint8Array) => {
      if (bytes.byteLength > MAX_PHOTO_BYTES || !photoType(bytes)) {
        throw new RequestError('invalid-request', 'Use a PNG, JPEG or WebP photo under 1 MB.');
      }

      await writeFileAtomic(path, bytes);
    },
    remove: () => rm(path, { force: true }),
    version: async () => {
      const photo = await read();

      return photo && Bun.hash(photo.bytes).toString(36);
    },
  };
};
