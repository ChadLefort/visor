// Server and CLI only: reads a file this user owns, for files that can hold credentials.
import { closeSync, constants, fstatSync, openSync, readSync } from 'node:fs';

import { isMissing } from './fs-errors';

/** Up to one byte past `maxBytes` of an open file, so a caller can tell it ran over. */
const readUpTo = (fd: number, maxBytes: number) => {
  const bytes = Buffer.alloc(maxBytes + 1);
  let size = 0;

  while (size < bytes.length) {
    const count = readSync(fd, bytes, size, bytes.length - size, null);

    if (!count) break;

    size += count;
  }

  return bytes.subarray(0, size);
};

/**
 * JSON from a regular file this user owns, opened without following a link and refused past
 * `maxBytes`, or undefined when there's no file. Any other failure throws `unavailable` alone,
 * since a parser's message could quote the credentials inside.
 */
export const readOwnedJson = (path: string, unavailable: string, maxBytes = 262_144): unknown => {
  let fd: number | undefined;

  try {
    // Nonblocking open and the checks after it also refuse a file swapped for a FIFO.
    fd = openSync(path, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK);

    const stat = fstatSync(fd);

    if (!stat.isFile() || stat.uid !== process.getuid?.() || stat.size > maxBytes)
      throw new Error('Unsafe file');

    const bytes = readUpTo(fd, maxBytes);

    if (bytes.length > maxBytes) throw new Error('File limit exceeded');

    return JSON.parse(bytes.toString('utf8').replace(/^﻿/, ''));
  } catch (error) {
    if (isMissing(error)) return undefined;

    // oxlint-disable-next-line preserve-caught-error -- Parser errors can contain credentials; this boundary deliberately redacts them.
    throw new Error(unavailable);
  } finally {
    if (fd !== undefined) closeSync(fd);
  }
};
