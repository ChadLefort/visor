import { lstat, realpath, stat } from 'node:fs/promises';

import { contains } from '@visor/shared/profile/paths.node';

export const DEFAULT_MAX_BYTES = 16 * 1024 * 1024;

export type SafeTranscriptFile = {
  path: string;
  size: number;
  mtimeMs: number;
  birthtimeMs: number;
};

export const assertSafeTranscriptFile = async (
  root: string,
  filePath: string,
): Promise<SafeTranscriptFile> => {
  const info = await lstat(filePath);

  if (!info.isFile()) throw new Error('Transcript path must be a regular file.');

  if (typeof process.getuid === 'function' && info.uid !== process.getuid()) {
    throw new Error('Transcript file owner mismatch.');
  }

  const [canonicalRoot, canonicalFile] = await Promise.all([realpath(root), realpath(filePath)]);

  if (!contains(canonicalRoot, canonicalFile) || canonicalFile === canonicalRoot) {
    throw new Error('Transcript file escapes adapter root.');
  }

  return {
    path: canonicalFile,
    size: info.size,
    mtimeMs: info.mtimeMs,
    birthtimeMs: info.birthtimeMs,
  };
};

const LETTER_BYTES = [
  { from: 0xf0, bytes: 4 },
  { from: 0xe0, bytes: 3 },
  { from: 0xc0, bytes: 2 },
];

/** How many of `bytes` make whole letters, short of a last one whose other bytes aren't written yet. */
const wholeLetters = (bytes: Uint8Array) => {
  const lead = bytes.findLastIndex((byte) => (byte & 0xc0) !== 0x80);
  const needed = LETTER_BYTES.find(({ from }) => (bytes[lead] ?? 0) >= from)?.bytes ?? 1;

  return bytes.length - lead < needed ? lead : bytes.length;
};

// oxlint-disable-next-line visor/comments -- Bun.file's behavior for a missing file
// Bun.file reads a missing file as empty, so the size comes from stat, which throws ENOENT.
const readBytes = async (filePath: string, start: number, end: number) => {
  const read = await Bun.file(filePath).slice(start, end).bytes();
  const bytes = read.subarray(0, wholeLetters(read));

  return { text: Buffer.from(bytes).toString('utf8'), offset: start + bytes.length };
};

export const readBoundedTail = async (filePath: string, maxBytes = DEFAULT_MAX_BYTES) => {
  const { size } = await stat(filePath);
  const start = Math.max(size - maxBytes, 0);
  const { text, offset } = await readBytes(filePath, start, size);

  if (start === 0) return { text, offset, truncated: false };

  const newline = text.indexOf('\n');

  return { text: newline === -1 ? '' : text.slice(newline + 1), offset, truncated: true };
};

export const readRange = async (filePath: string, offset: number, maxBytes = DEFAULT_MAX_BYTES) => {
  const { size } = await stat(filePath);

  if (size < offset) return { text: '', offset: size, reset: true };

  return {
    ...(await readBytes(filePath, offset, Math.min(size, offset + maxBytes))),
    reset: false,
  };
};
