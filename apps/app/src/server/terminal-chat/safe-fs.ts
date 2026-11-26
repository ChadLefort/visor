import { lstat, open, realpath } from 'node:fs/promises';

import { contains } from '@visor/shared/paths.node';

export const DEFAULT_MAX_BYTES = 16 * 1024 * 1024;

export type SafeTranscriptFile = {
  path: string;
  size: number;
  mtimeMs: number;
  birthtimeMs: number;
};

/**
 * Verifies a transcript path is an owner-owned regular file confined inside `root`, rejecting
 * symlinks, FIFOs, and path traversal.
 */
export const assertSafeTranscriptFile = async (
  root: string,
  filePath: string,
): Promise<SafeTranscriptFile> => {
  const info = await lstat(filePath);

  if (!info.isFile()) throw new Error('Transcript path must be a regular file.');

  if (typeof process.getuid === 'function' && info.uid !== process.getuid())
    throw new Error('Transcript file owner mismatch.');

  const [canonicalRoot, canonicalFile] = await Promise.all([realpath(root), realpath(filePath)]);

  if (!contains(canonicalRoot, canonicalFile) || canonicalFile === canonicalRoot)
    throw new Error('Transcript file escapes adapter root.');

  return {
    path: canonicalFile,
    size: info.size,
    mtimeMs: info.mtimeMs,
    birthtimeMs: info.birthtimeMs,
  };
};

/** Reads up to the last `maxBytes` of a JSONL file, aligning to a line boundary when truncated. */
export const readBoundedTail = async (filePath: string, maxBytes = DEFAULT_MAX_BYTES) => {
  const handle = await open(filePath, 'r');

  try {
    const { size } = await handle.stat();

    if (size === 0) return { text: '', offset: 0, truncated: false };

    const truncated = size > maxBytes;
    const start = truncated ? size - maxBytes : 0;
    const length = size - start;
    const buffer = Buffer.allocUnsafe(length);
    const { bytesRead } = await handle.read(buffer, 0, length, start);
    const decoded = buffer.subarray(0, bytesRead).toString('utf8');

    if (!truncated) return { text: decoded, offset: start + bytesRead, truncated: false };

    const newline = decoded.indexOf('\n');
    const text = newline === -1 ? '' : decoded.slice(newline + 1);

    return { text, offset: start + bytesRead, truncated: true };
  } finally {
    await handle.close();
  }
};

/** Reads newly appended bytes starting at `offset`, signaling `reset` when the file shrank. */
export const readRange = async (filePath: string, offset: number, maxBytes = DEFAULT_MAX_BYTES) => {
  const handle = await open(filePath, 'r');

  try {
    const { size } = await handle.stat();

    if (size < offset) return { text: '', offset: size, reset: true };

    if (size === offset) return { text: '', offset, reset: false };

    const length = Math.min(size - offset, maxBytes);
    const buffer = Buffer.allocUnsafe(length);
    const { bytesRead } = await handle.read(buffer, 0, length, offset);

    return {
      text: buffer.subarray(0, bytesRead).toString('utf8'),
      offset: offset + bytesRead,
      reset: false,
    };
  } finally {
    await handle.close();
  }
};
