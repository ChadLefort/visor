import { randomUUID } from 'node:crypto';

import type { CodeFile, CodeFileSaveRequest } from '@visor/shared/code/code';
import { codeImageType } from '@visor/shared/images/local-images';
import { WorkflowControlError } from '@visor/shared/responses';

import type { Handle } from '~/server/files/access';

import { formatCodeText } from '../lint-and-format/format';
import { codeEntry, openCodeFile } from './code-access';
import { largeFileBody, largeFileHeader, TOO_BIG_TO_SAVE } from './large-file';
import { MAX_FILE_BYTES, oneAtATime, revisionOf } from './revision';
import {
  BINARY_FILE,
  BINARY_SNIFF_BYTES,
  decodeFileText,
  NOT_UTF8,
  strictUtf8,
} from './text-encoding';

const MAX_IMAGE_BYTES = 20 * 1024 * 1024;

const invalid = (message: string) => new WorkflowControlError('invalid-request', message);

export const readCodeFile = async (folder: string, path: string): Promise<CodeFile> => {
  using handle = await openCodeFile(folder, path);

  const { size } = await handle.stat();

  if (size > MAX_FILE_BYTES) {
    return await largeFileHeader(handle, path);
  }

  const bytes = await handle.bytes(MAX_FILE_BYTES);
  const decoded = decodeFileText(bytes);

  if (!decoded) return { path, size, unavailable: BINARY_FILE };

  const { text, encoding } = decoded;

  return {
    path,
    size,
    text,
    revision: revisionOf(bytes),
    ...(encoding ? { encoding, refused: NOT_UTF8 } : {}),
  };
};

export const readLargeCodeFile = async (folder: string, path: string) => {
  const handle = await openCodeFile(folder, path);

  try {
    const body = await largeFileBody(handle, path);

    if (!(body instanceof ReadableStream)) handle.close();

    return body;
  } catch (error) {
    handle.close();

    throw error;
  }
};

export const readCodeImage = async (folder: string, path: string) => {
  const type = codeImageType(path);

  if (!type) throw invalid('That file isn’t an image Visor can show.');

  using handle = await openCodeFile(folder, path, 'image');

  if ((await handle.stat()).size > MAX_IMAGE_BYTES)
    throw invalid('This image is over 20 MB, so it is not shown.');

  return { type, bytes: await handle.bytes(MAX_IMAGE_BYTES) };
};

export type CodeFileSave = Omit<CodeFileSaveRequest, 'folder'>;

const checkSave = async (file: Handle, save: CodeFileSave) => {
  using read = file;

  const info = await read.stat();

  if (info.size > MAX_FILE_BYTES) throw invalid(TOO_BIG_TO_SAVE);

  const current = await read.bytes(MAX_FILE_BYTES);

  if (current.subarray(0, BINARY_SNIFF_BYTES).includes(0) || strictUtf8(current) === undefined)
    throw invalid(NOT_UTF8);

  if (save.revision !== undefined && save.revision !== revisionOf(current))
    throw new WorkflowControlError('stale', 'This file changed on disk since you opened it.');

  return { info, current };
};

/** Saves a file, formatted first with `format` when the save asks, unless it changed on disk since. */
export const writeCodeFile = async (
  folder: string,
  save: CodeFileSave,
  format = formatCodeText,
) => {
  await checkSave(await openCodeFile(folder, save.path, 'write'), save);

  const text = save.format ? await format(folder, save.path, save.text) : save.text;

  return oneAtATime(folder, async () => {
    const { directory: parent, name } = await codeEntry(folder, save.path);
    using directory = parent;
    const temporary = `.pi-${randomUUID()}`;

    try {
      const { info, current } = await checkSave(directory.open(name, 'r+'), save);
      const encoded = Buffer.from(text);
      const hasBom = current[0] === 0xef && current[1] === 0xbb && current[2] === 0xbf;
      const bytes = hasBom ? Buffer.concat([current.subarray(0, 3), encoded]) : encoded;

      if (bytes.byteLength > MAX_FILE_BYTES) throw invalid(TOO_BIG_TO_SAVE);

      {
        using file = directory.open(temporary, 'wx', info.mode);

        file.write(bytes, info.mode);
      }

      // It looks once more just before the rename, which leaves only a moment's gap.
      await checkSave(directory.open(name, 'r+'), save);
      directory.move(temporary, directory, name, 'replace');

      return { path: save.path, size: bytes.byteLength, text, revision: revisionOf(bytes) };
    } finally {
      directory.discard(temporary);
    }
  });
};
