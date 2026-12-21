import { randomUUID } from 'node:crypto';
import { fstatSync } from 'node:fs';
import { join } from 'node:path';

import { CODE_TOO_BIG_TO_SAVE, MAX_CODE_FILE_BYTES } from '@visor/shared/code/code';
import type { CodeFile, CodeFileSaveRequest } from '@visor/shared/code/code';
import { codeImageType } from '@visor/shared/images/local-images';
import { RequestError } from '@visor/shared/responses';
import { LRUCache } from 'lru-cache';

import type { Handle } from '~/server/files/access';

import { formatCodeText } from '../lint-and-format/format';
import { codeEntry, isCodePath, openCodeFile } from './code-access';
import { largeFileBody, largeFileHeader } from './large-file';
import { oneAtATime, revisionOf } from './revision';
import {
  BINARY_FILE,
  BINARY_SNIFF_BYTES,
  decodeFileText,
  NOT_UTF8,
  strictUtf8,
} from './text-encoding';

const MAX_IMAGE_BYTES = 20 * 1024 * 1024;
const FILE_CACHE_BYTES = 16 * 1024 * 1024;

type CachedCodeFile = { stamp: string; file: CodeFile };

// oxlint-disable-next-line visor/comments -- lru-cache rejects zero sizes
const fileCache = new LRUCache<string, CachedCodeFile>({
  maxSize: FILE_CACHE_BYTES,
  sizeCalculation: ({ file }) => ('text' in file ? file.text.length * 2 + 256 : 256),
});

const fileStamp = (fd: number) => {
  const info = fstatSync(fd, { bigint: true });

  return {
    size: Number(info.size),
    stamp: `${info.dev}:${info.ino}:${info.size}:${info.mtimeNs}:${info.ctimeNs}`,
  };
};

const invalid = (message: string) => new RequestError('invalid-request', message);

export const readCodeFile = async (directory: string, path: string): Promise<CodeFile> => {
  try {
    return await readOpenedCodeFile(directory, path);
  } catch (error) {
    if (!isCodePath(path) || !(error instanceof RequestError) || error.code !== 'invalid-request') {
      throw error;
    }

    return { path, size: 0, unavailable: error.message };
  }
};

const readOpenedCodeFile = async (directory: string, path: string): Promise<CodeFile> => {
  using handle = await openCodeFile(directory, path);

  const { size, stamp } = fileStamp(handle.fd);

  if (size > MAX_CODE_FILE_BYTES) {
    return await largeFileHeader(handle, path);
  }

  const cached = fileCache.get(handle.path);

  if (cached && cached.stamp === stamp) {
    return cached.file.path === path ? cached.file : { ...cached.file, path };
  }

  const bytes = await handle.bytes(MAX_CODE_FILE_BYTES);
  const decoded = decodeFileText(bytes);

  const file: CodeFile = decoded
    ? {
        path,
        size,
        text: decoded.text,
        revision: revisionOf(bytes),
        ...(decoded.encoding ? { encoding: decoded.encoding, refused: NOT_UTF8 } : {}),
      }
    : { path, size, unavailable: BINARY_FILE };

  fileCache.set(handle.path, { stamp, file });

  return file;
};

export const readLargeCodeFile = async (directory: string, path: string) => {
  const handle = await openCodeFile(directory, path);

  try {
    const body = await largeFileBody(handle, path);

    if (!(body instanceof ReadableStream)) handle.close();

    return body;
  } catch (error) {
    handle.close();

    throw error;
  }
};

export const readCodeImage = async (directory: string, path: string) => {
  const type = codeImageType(path);

  if (!type) throw invalid('That file isn’t an image Visor can show.');

  using handle = await openCodeFile(directory, path, 'image');

  if ((await handle.stat()).size > MAX_IMAGE_BYTES) {
    throw invalid('This image is over 20 MB, so it is not shown.');
  }

  return { type, bytes: await handle.bytes(MAX_IMAGE_BYTES) };
};

export type CodeFileSave = Omit<CodeFileSaveRequest, 'folder'>;

const checkSave = async (file: Handle, save: CodeFileSave) => {
  using read = file;

  const info = await read.stat();

  if (info.size > MAX_CODE_FILE_BYTES) throw invalid(CODE_TOO_BIG_TO_SAVE);

  const current = await read.bytes(MAX_CODE_FILE_BYTES);

  if (current.subarray(0, BINARY_SNIFF_BYTES).includes(0) || strictUtf8(current) === undefined) {
    throw invalid(NOT_UTF8);
  }

  if (save.revision !== undefined && save.revision !== revisionOf(current)) {
    throw new RequestError('stale', 'This file changed on disk since you opened it.');
  }

  return { info, current };
};

export const writeCodeFile = async (root: string, save: CodeFileSave, format = formatCodeText) => {
  await checkSave(await openCodeFile(root, save.path, 'write'), save);

  const text = save.format ? await format(root, save.path, save.text) : save.text;

  return oneAtATime(root, async () => {
    const { directory: parent, name } = await codeEntry(root, save.path);
    using directory = parent;
    const temporary = `.pi-${randomUUID()}`;

    try {
      const { info, current } = await checkSave(directory.open(name, 'r+'), save);
      const encoded = Buffer.from(text);
      const hasBom = current[0] === 0xef && current[1] === 0xbb && current[2] === 0xbf;
      const bytes = hasBom ? Buffer.concat([current.subarray(0, 3), encoded]) : encoded;

      if (bytes.byteLength > MAX_CODE_FILE_BYTES) throw invalid(CODE_TOO_BIG_TO_SAVE);

      {
        using file = directory.open(temporary, 'wx', info.mode);

        file.write(bytes, info.mode);
      }

      // It looks once more just before the rename, which leaves only a moment's gap.
      await checkSave(directory.open(name, 'r+'), save);
      directory.move(temporary, directory, name, 'replace');
      fileCache.delete(join(directory.path, name));

      return { path: save.path, size: bytes.byteLength, text, revision: revisionOf(bytes) };
    } finally {
      directory.discard(temporary);
    }
  });
};
